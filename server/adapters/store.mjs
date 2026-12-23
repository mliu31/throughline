// Everything the app keeps about a person, in one encrypted SQLite file: records, links, answers, requests, and the papers,
// scans and letters themselves. Each thing is saved whole, as it arrived, as one row.
import { createHash, hkdfSync, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { Worker } from "node:worker_threads";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import Database from "better-sqlite3-multiple-ciphers";
import { migrations } from "./migrations.mjs";

// URI names, for the read-only opening below. This library reads it when a program opens its first connection, so it is set
// before any is. A plain path still opens as it always did.
process.env.SQLITE_USE_URI ??= "1";

export const fileName = "throughline.db";
// The layout a new file starts with is version 1, frozen. Every change after it is a numbered migration, run on new files too,
// so there is one path to the newest layout.
export const version = migrations.at(-1).version;
// SQLite keeps at most 1,000,000,000 bytes in one value, and the app takes scans of up to 2 GB, so a file is kept in pieces.
const pieceSize = 64 * 1048576;
// What each list in a workspace is kept in. Anything else a workspace holds is one row in `part`.
const tables = { nodes: "record", edges: "link", recordRequests: "request", sources: "source", answers: "answer" };
const shape = `
  create table record (profile text not null, id text not null, place integer not null, body text not null,
    kind text generated always as (json_extract(body, '$.kind')) virtual, source text generated always as (json_extract(body, '$.source')) virtual,
    date text generated always as (json_extract(body, '$.date')) virtual, title text generated always as (json_extract(body, '$.title')) virtual, primary key (profile, id));
  create index record_by_date on record (profile, date);
  create index record_by_kind on record (profile, kind, date);
  create index record_by_source on record (profile, source, date);
  create table link (profile text not null, id text not null, place integer not null, body text not null,
    a text generated always as (json_extract(body, '$.from')) virtual, b text generated always as (json_extract(body, '$.to')) virtual,
    label text generated always as (json_extract(body, '$.label')) virtual, primary key (profile, id));
  create index link_from on link (profile, a);
  create index link_to on link (profile, b);
  create table request (profile text not null, id text not null, place integer not null, body text not null, primary key (profile, id));
  create table source (profile text not null, id text not null, place integer not null, body text not null, primary key (profile, id));
  create table answer (profile text not null, id text not null, place integer not null, body text not null, primary key (profile, id));
  create table part (profile text not null, id text not null, place integer not null, body text not null, primary key (profile, id));
  create table file (name text primary key, saved text not null, size integer not null, data blob not null);`;

// ---------- The recovery key. It is the one secret: the file is opened with it, and the patient keeps a copy on paper.
// No letters or digits that look alike, so it can be read back from a page.
const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const newKey = () => Array.from(randomBytes(28), (byte, i) => (i && i % 4 === 0 ? "-" : "") + letters[byte % 32]).join("");
export function readKey(text) {
  const typed = String(text ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return typed.length === 28 && [...typed].every((letter) => letters.includes(letter)) ? typed.match(/.{4}/g).join("-") : "";
}
const opens = (key) => Buffer.from(hkdfSync("sha256", key.replaceAll("-", ""), "throughline", "workspace", 32)).toString("hex");

// Where the computer keeps it, so it is typed only on a new computer. Windows ties it to this person's sign-in. A Mac and Linux have a password store.
const run = (program, args, input) => { const done = spawnSync(program, args, { input, encoding: "utf8", windowsHide: true, timeout: 20000 }); return done.status === 0 ? done.stdout.trim() : ""; };
const windows = (dir) => {
  const kept = path.join(dir, "throughline.key"), shell = (script, input) => run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Add-Type -AssemblyName System.Security; $in = [Console]::In.ReadToEnd().Trim(); " + script], input);
  return {
    read: () => fs.existsSync(kept) ? shell("[Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($in), $null, 'CurrentUser'))", fs.readFileSync(kept, "utf8")) : "",
    write: (key) => { const locked = shell("[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($in), $null, 'CurrentUser'))", key); if (locked) fs.writeFileSync(kept, locked, { mode: 0o600 }); },
  };
};
const account = (dir) => createHash("sha256").update(path.resolve(dir)).digest("hex").slice(0, 16);
const mac = (dir) => ({ read: () => run("security", ["find-generic-password", "-s", "throughline", "-a", account(dir), "-w"]), write: (key) => run("security", ["-i"], `add-generic-password -U -s throughline -a ${account(dir)} -w ${key}\n`) });
const linux = (dir) => ({ read: () => run("secret-tool", ["lookup", "app", "throughline", "place", account(dir)]), write: (key) => run("secret-tool", ["store", "--label=throughline", "app", "throughline", "place", account(dir)], key) });
// A key in the settings (RECORDS_KEY) is used as it is and never saved, for a computer with no password store.
export const keeper = (dir, given = process.env.RECORDS_KEY) => given ? { read: () => given, write() {} } : ({ win32: windows, darwin: mac }[process.platform] || linux)(dir);

// ---------- Opening it
// An error whose words are written for the patient and hold nothing about them, so the app can show it as it is.
export class Plain extends Error {}
export class Locked extends Plain {}
// The file as a URI. SQLite takes no server in one, so a file on a network share, \\server\share\..., is given whole as its
// path: file:////server/share/...
const uriOf = (at) => process.platform === "win32" && /^\\\\[^?.\\]/.test(at) ? "file:////" + at.slice(2).split("\\").map(encodeURIComponent).join("/") : pathToFileURL(at).href;
// A read-only opening leaves nothing beside the file. On its first read SQLite makes `-wal` and `-shm` files for a file in WAL
// mode, even on a read-only connection. While the app has the file open, its own are there already and are read with it. When
// none is there, everything is in the file itself, so it is opened as immutable, which makes no file and takes no lock: whoever
// opens it so keeps it open only for a moment, as mcp.mjs does for each question, since the app could start and write meanwhile.
// A `-wal` with no `-shm` beside it was left by an app that stopped without closing: reading it would make a `-shm`, so the
// file is not read until the app opens it and finishes what it was saving.
function untouched(at) {
  if (!fs.existsSync(at + "-wal")) {
    try { return new Database(uriOf(at) + "?immutable=1", { readonly: true, fileMustExist: true }); } catch { /* URI names are off. */ }
    return new Database(at, { readonly: true, fileMustExist: true });
  }
  if (!fs.existsSync(at + "-shm")) throw new Plain("Throughline stopped before it finished saving. Open it once, then try again.");
  return new Database(at, { readonly: true, fileMustExist: true });
}
// A records file that is gone while its backups are here is never started over empty: that would hide the records, and the
// daily copies of an empty file would push the real ones out.
const missing = (dir) => {
  const newest = listBackups(dir)[0];
  return newest && new Plain("Your records file is missing. Your backups are untouched. To put back the newest one, close throughline and run: npm run restore " + newest.name);
};
// The store in a folder. A new one gets its own key. One whose key this computer does not have throws Locked until the key is typed.
// `steps` is for tests that need a file as an older version left it. `readonly` is for another program, such as the agent's
// tools: it never creates, upgrades or writes the file, and only opens one the app has already brought up to date.
// `moveIn` is for the app: a new file takes in what was saved before there was a database, then every upgrade step runs on it.
// `piece` is the most bytes a file keeps in one row, lowered by tests so a large file can be small.
export function openStore(dir, { typed, keys = keeper(dir), create = true, steps = migrations, readonly = false, moveIn = false, piece = pieceSize } = {}) {
  const newest = steps.at(-1)?.version ?? 1;
  const at = path.join(dir, fileName), fresh = !fs.existsSync(at);
  if (fresh && readonly && (oldJsons(dir).length || oldFiles(dir).length)) throw new Plain("Open throughline once, so it can bring these records in.");
  if (fresh && (readonly || create) && missing(dir)) throw missing(dir);
  if (fresh && (!create || readonly)) return null;
  if (!readonly) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  let key = readKey(typed ?? keys.read());
  if (!key && !fresh) throw new Locked("Enter your recovery key.");
  if (fresh) {
    key ||= newKey();
    keys.write(key);
    // Nothing is locked away before the computer has shown it can give the key back.
    if (readKey(keys.read()) !== key) throw Error("This computer could not keep the key to your records. Set RECORDS_KEY in .env, then start throughline again.");
  }
  const db = readonly ? untouched(at) : new Database(at);
  try {
    db.pragma(`key = "raw:${opens(key)}"`);
    db.prepare("select count(*) from sqlite_master").get();
  } catch (error) {
    db.close();
    if (error.code === "SQLITE_NOTADB") throw new Locked("That key does not open these records.");
    throw error;
  }
  if (readonly) {
    db.pragma("query_only = 1");
    db.pragma("busy_timeout = 5000");
    const held = db.pragma("user_version", { simple: true });
    if (held !== newest) { db.close(); throw new Plain(held > newest ? newer : "Open throughline once, so it can bring these records up to date."); }
    return workspace(db, key, dir, piece);
  }
  if (typed) keys.write(key);
  db.pragma("busy_timeout = 5000");
  db.pragma("journal_mode = wal");
  db.pragma("synchronous = full");
  db.pragma("secure_delete = on");
  db.pragma("temp_store = memory");
  // A large scan passes through the `-wal` on its way in. Once it is in the file, the `-wal` shrinks back to this.
  db.pragma("journal_size_limit = " + 64 * 1048576);
  const store = workspace(db, key, dir, piece);
  try {
    if (moveIn && !fresh) startOver(db, dir);
    upgrade(db, store, { dir, key, steps, newest, moveIn });
  }
  catch (error) { db.close(); throw error; }
  return store;
}

// An earlier version opened a new file before it moved the older files in, so a move that failed could leave a file with its
// layout and nothing in it beside them. Holding nothing, it starts over as a new file would, and takes them in.
function startOver(db, dir) {
  if (!db.pragma("user_version", { simple: true }) || (!oldJsons(dir).length && !oldFiles(dir).length)) return;
  const tables = db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'").pluck().all();
  const holds = (table) => db.prepare(`select 1 from "${table}"${table === "part" ? " where not (profile = '' and id = 'sessions')" : ""} limit 1`).get();
  if (tables.some(holds)) return;
  db.transaction(() => {
    for (const table of tables) db.exec(`drop table "${table}"`);
    db.pragma("user_version = 0");
  }).immediate();
}

const newer = "These records were saved by a newer throughline. Update it, then open them again.";
// Brings a file up to this version's layout: a new one gets the first layout, then every step after it runs, or none does.
// Two programs can open an older file at once. The first takes the write lock and upgrades it; the other waits for the lock,
// then reads the version again and finds nothing left to do.
function upgrade(db, store, { dir, key, steps, newest, moveIn }) {
  const held = () => db.pragma("user_version", { simple: true });
  if (held() > newest) throw new Plain(newer);
  if (held() === newest) return;
  // Another program upgrading a large file holds the lock while it makes its backup.
  db.pragma("busy_timeout = 300000");
  try {
    db.transaction(() => {
      const from = held();
      if (from > newest) throw new Plain(newer);
      if (from === newest) return;
      let moved;
      if (from) {
        // Records already kept are backed up first. The copy is read through a connection of its own, since this one holds
        // the lock, and it sees the records as they are: nothing has been written yet.
        backUp(path.join(dir, fileName), key, dir, "before-v" + newest, 3);
      } else {
        db.exec(shape);
        db.pragma("user_version = 1");
        if (moveIn) moved = copyIn(store, dir);
      }
      const profiles = db.prepare("select distinct profile from part where profile != ''").pluck().all();
      for (const step of steps.filter((one) => one.version > (from || 1))) {
        step.up({ db, profiles, load: store.load, save: store.save });
        db.pragma("user_version = " + step.version);
      }
      // The papers and scans come in after the steps, which never change a file, in the layout that can keep a large one.
      moved?.();
    }).immediate();
  } catch (error) {
    if (error instanceof Plain) throw error;
    if (error.code === "SQLITE_BUSY") throw new Plain("Another window is bringing these records up to date. Try again once it is done.", { cause: error });
    // What went wrong is kept as the cause and not said: a message from deep inside can quote a record.
    throw new Plain("These records could not be updated to this version of throughline, so nothing was changed.", { cause: error });
  } finally {
    db.pragma("busy_timeout = 5000");
  }
}

// ---------- Copies to go back to. Each is the whole file, locked with the same key, in the folder beside it.
export const backupFolder = (dir) => path.join(dir, "backups");
const backupName = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[a-z0-9-]{1,40}\.db$/;
// Newest first.
export const listBackups = (dir) => {
  const folder = backupFolder(dir);
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder).filter((name) => backupName.test(name)).sort().reverse()
    .map((name) => { const at = path.join(folder, name), { size } = fs.statSync(at); return { name, at, size, reason: name.slice(25, -3), made: name.slice(0, 24).replace(/T(\d\d)-(\d\d)-(\d\d)-/, "T$1:$2:$3.") }; });
};
// Opens a copy with the key and checks it whole. These two run here or, for the daily copy, in a thread of their own,
// so they take what they use as arguments.
function opensWith(Database, fs, at, hex) {
  const head = Buffer.alloc(16), fd = fs.openSync(at, "r");
  try { fs.readSync(fd, head, 0, 16, 0); } finally { fs.closeSync(fd); }
  if (head.toString("latin1").startsWith("SQLite format 3")) return false;
  const copy = new Database(at, { readonly: true, fileMustExist: true });
  try { copy.pragma(`key = "raw:${hex}"`); return copy.pragma("integrity_check", { simple: true }) === "ok"; }
  catch { return false; }
  finally { copy.close(); }
}
// VACUUM INTO writes the copy through a connection that has the key, so the copy is locked with it too. SQLite's backup API
// would not do that. A copy that fails its check is never kept.
function copyAndCheck(Database, fs, opensWith, from, at, hex) {
  const source = typeof from === "string" ? new Database(from, { readonly: true, fileMustExist: true }) : from;
  try {
    if (source !== from) source.pragma(`key = "raw:${hex}"`);
    source.prepare("vacuum into ?").run(at);
  } finally { if (source !== from) source.close(); }
  if (!opensWith(Database, fs, at, hex)) { fs.rmSync(at, { force: true }); throw Error("The backup did not pass its check, so it was not kept."); }
}
const sqlite = createRequire(import.meta.url).resolve("better-sqlite3-multiple-ciphers");
const inThread = `const { workerData: w } = require("node:worker_threads");
(${copyAndCheck})(require(w.sqlite), require("node:fs"), ${opensWith}, w.from, w.at, w.hex);`;
// A copy is written under a name of its own, with the number of the program writing it, and takes its real name only once
// it is whole and checked. One a crash left unfinished is never listed or counted, and the next backup removes it, with the
// journal SQLite writes beside it while it copies.
const unfinished = /^.+\.db\.(\d+)\.partial(?:-journal)?$/;
const writing = new Set();
const running = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === "EPERM"; } };
function clearUnfinished(folder) {
  for (const name of fs.readdirSync(folder)) {
    const pid = Number(unfinished.exec(name)?.[1]), at = path.join(folder, name);
    if (pid && !writing.has(at) && (pid === process.pid || !running(pid))) fs.rmSync(at, { force: true });
  }
}
function newBackup(dir, reason) {
  if (!/^[a-z0-9-]{1,40}$/.test(reason)) throw Error("A backup needs a short plain name.");
  const folder = backupFolder(dir);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  clearUnfinished(folder);
  let made = Date.now(), at;
  // Two in the same millisecond take the next one, so no copy is ever written over.
  while (fs.existsSync(at = path.join(folder, new Date(made).toISOString().replace(/[:.]/g, "-") + "-" + reason + ".db")) || writing.has(at + "." + process.pid + ".partial")) made++;
  const temp = at + "." + process.pid + ".partial";
  writing.add(temp);
  return { at, temp };
}
// The copy is on the disk before it takes its name, so a power cut cannot leave a named copy that is only partly written.
function finish(temp, at) {
  const fd = fs.openSync(temp, "r+");
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(temp, at);
}
const dropUnfinished = (temp) => { writing.delete(temp); fs.rmSync(temp, { force: true }); };
// A copy dated over a minute ahead of the clock was made while the clock was wrong, so how old it is cannot be known.
const ahead = (one, now = Date.now()) => Date.parse(one.made) > now + 60000;
// Each kind keeps its own newest few, so daily copies never push out the one made before an upgrade. The copy just made is
// always kept, and copies dated ahead of the clock count as the oldest.
function keepNewest(dir, reason, keep, made) {
  const others = listBackups(dir).filter((one) => one.reason === reason && one.at !== made);
  others.sort((a, b) => ahead(a) - ahead(b));
  for (const old of others.slice(Math.max(keep - 1, 0))) fs.rmSync(old.at, { force: true });
}
// `from` is an open connection, or the records' path for a connection of its own.
function backUp(from, key, dir, reason, keep) {
  const { at, temp } = newBackup(dir, reason);
  try {
    copyAndCheck(Database, fs, opensWith, from, temp, opens(key));
    finish(temp, at);
  } finally { dropUnfinished(temp); }
  keepNewest(dir, reason, keep, at);
  return at;
}
// The same, in a thread of its own: copying a large file takes seconds, and the app keeps answering meanwhile.
function backUpQuietly(key, dir, reason, keep) {
  const { at, temp } = newBackup(dir, reason);
  return new Promise((done, failed) => {
    let error;
    const thread = new Worker(inThread, { eval: true, workerData: { sqlite, from: path.join(dir, fileName), at: temp, hex: opens(key) } });
    thread.once("error", (thrown) => { error = thrown; });
    thread.once("exit", (code) => {
      try {
        if (code || error) throw error || Error("The backup stopped before it was done.");
        finish(temp, at);
        keepNewest(dir, reason, keep, at);
        done(at);
      } catch (thrown) { failed(thrown); }
      finally { dropUnfinished(temp); }
    });
  });
}

// What version of throughline last wrote a copy.
function versionOf(at, hex) {
  const copy = new Database(at, { readonly: true, fileMustExist: true });
  try { copy.pragma(`key = "raw:${hex}"`); return copy.pragma("user_version", { simple: true }); }
  finally { copy.close(); }
}
// A file SQLite cannot read: a key that does not open it, or pages that are damaged or missing.
const unreadable = (error) => error instanceof Locked || /^SQLITE_(CORRUPT|NOTADB|IOERR)/.test(error?.code || error?.cause?.code || "");
// A file another program has open cannot be replaced on Windows.
const busy = (error) => ["EBUSY", "EPERM", "EACCES"].includes(error?.code);

// Puts a copy back in place of the records. The app must be closed. The records as they were go into a backup first. If
// they cannot be read, the damaged file is set aside whole beside the backups, under a name that is never listed as one.
// It resolves to the backup put back, with `setAside`, the damaged file's path, when there was one, and `missing` when there
// were no records to replace.
export function restoreBackup(dir, name, { keys = keeper(dir), keep = 7 } = {}) {
  const chosen = listBackups(dir).find((one) => one.name === name);
  if (!chosen) throw Error("There is no backup by that name.");
  const at = path.join(dir, fileName), gone = !fs.existsSync(at);
  const key = readKey(keys.read());
  if (!key) throw new Locked("Enter your recovery key.");
  // Everything about the copy is checked before anything changes.
  if (!opensWith(Database, fs, chosen.at, opens(key))) throw Error("That backup does not open with this computer's key, so nothing was changed.");
  if (versionOf(chosen.at, opens(key)) > version) throw Error("That backup was made by a newer throughline. Update throughline, then put it back. Nothing was changed.");
  let healthy = false;
  if (!gone) try {
    const current = openStore(dir, { keys, create: false });
    try { healthy = current.check(); if (healthy) current.backup("before-restore", keep); }
    finally { current.close(); }
  } catch (error) {
    // The copy opens with this computer's key, so records it cannot read are damaged.
    if (!unreadable(error)) throw error;
  }
  let setAside;
  if (!healthy && !gone) {
    setAside = path.join(backupFolder(dir), "damaged-" + new Date().toISOString().replace(/[:.]/g, "-") + "-" + fileName);
    fs.mkdirSync(backupFolder(dir), { recursive: true, mode: 0o700 });
    fs.copyFileSync(at, setAside, fs.constants.COPYFILE_EXCL);
    if (fs.existsSync(at + "-wal")) fs.copyFileSync(at + "-wal", setAside + "-wal", fs.constants.COPYFILE_EXCL);
  }
  const waiting = at + ".restoring";
  fs.copyFileSync(chosen.at, waiting);
  try {
    // A journal left beside the file belongs to the records being replaced.
    for (const extra of ["-wal", "-shm"]) fs.rmSync(at + extra, { force: true });
    fs.renameSync(waiting, at);
  } catch (error) {
    fs.rmSync(waiting, { force: true });
    if (busy(error)) throw Error("Another program has your records open, so nothing was put back. Close throughline and anything else using them, then try again.", { cause: error });
    throw error;
  }
  const back = openStore(dir, { keys, create: false });
  try { if (!back.check()) throw Error("The records put back did not pass their check."); } finally { back.close(); }
  return { ...chosen, ...(setAside && { setAside }), ...(gone && { missing: true }) };
}

const mark = (text) => createHash("sha1").update(text).digest("base64");
// What a list saves each thing under: its own id, or for one without an id, where it stands.
const entries = (value) => {
  if (!Array.isArray(value)) return Object.entries(value);
  const used = new Set();
  return value.map((item, i) => {
    const id = item?.id === undefined || used.has(String(item.id)) ? "#" + i : String(item.id);
    used.add(id);
    return [id, item];
  });
};
function workspace(db, key, dir, piece = pieceSize) {
  const all = new Map(), ready = (sql) => all.get(sql) || all.set(sql, db.prepare(sql)).get(sql);
  // A short mark of each saved row, so saving writes only what changed. Several programs can read; only the app saves.
  const marks = new Map();
  // A file's first piece is kept with its name and whole size, and the rest in `piece`, numbered from 1. A file kept before
  // there were pieces is one piece. A layout from before version 6 has no `piece`, and keeps each file whole.
  let pieced = false;
  const inPieces = () => pieced ||= !!ready("select 1 from sqlite_master where type = 'table' and name = 'piece'").get();
  function* pieces(name) {
    const first = ready("select data from file where name = ?").get(name);
    if (!first) throw Error("This file is not saved here.");
    yield first.data;
    const more = inPieces() ? ready("select count(*) as n from piece where name = ?").get(name).n : 0;
    for (let n = 1; n <= more; n++) yield ready("select data from piece where name = ? and n = ?").get(name, n).data;
  }
  // Writes a file piece by piece: `next(size)` gives the next that many bytes. It returns the file's fingerprint.
  const keepFile = db.transaction((name, size, saved, next) => {
    if (inPieces()) ready("delete from piece where name = ?").run(name);
    const step = inPieces() ? piece : Math.max(size, 1), sum = createHash("sha256");
    let at = 0, n = 0;
    do {
      const bit = next(Math.min(step, size - at));
      sum.update(bit);
      if (n) ready("insert into piece (name, n, data) values (?, ?, ?)").run(name, n, bit);
      else ready("insert or replace into file (name, saved, size, data) values (?, ?, ?, ?)").run(name, saved, size, bit);
      at += bit.length;
      n++;
    } while (at < size);
    return sum.digest("hex");
  });
  const put = (name, data, saved) => { let at = 0; keepFile(name, data.length, saved, (size) => data.subarray(at, at += size)); };
  const files = {
    has: (name) => !!ready("select 1 from file where name = ?").get(name),
    // In one read transaction, so a file another program is rewriting is read as it was, whole.
    read: db.transaction((name) => {
      const size = ready("select size from file where name = ?").get(name)?.size;
      let out, at = 0;
      for (const bit of pieces(name)) {
        if (bit.length === size) return bit;
        at += bit.copy(out ||= Buffer.allocUnsafe(size), at);
      }
      if (at !== size) throw Error("This file was not saved whole.");
      return out;
    }),
    write: (name, data) => put(name, data, new Date().toISOString()),
    put,
    // A file on the disk, read and kept one piece at a time, so a scan larger than the memory can spare comes in too. It
    // returns the fingerprint of what was read.
    putFrom(name, from, saved) {
      const fd = fs.openSync(from, "r");
      try {
        return keepFile(name, fs.fstatSync(fd).size, saved, (size) => {
          const bit = Buffer.allocUnsafe(size);
          for (let got = 0, read; got < size; got += read) if (!(read = fs.readSync(fd, bit, got, size - got, null))) throw Error("A file changed while it was being copied.");
          return bit;
        });
      } finally { fs.closeSync(fd); }
    },
    // The fingerprint of a saved file, read one piece at a time.
    sum: db.transaction((name) => { const sum = createHash("sha256"); for (const bit of pieces(name)) sum.update(bit); return sum.digest("hex"); }),
    remove: db.transaction((name) => { ready("delete from file where name = ?").run(name); if (inPieces()) ready("delete from piece where name = ?").run(name); }),
    list: (start) => ready("select name, saved, size from file where name >= ? and name < ? order by name").all(start, start + "\uffff"),
    saved: (name) => ready("select saved from file where name = ?").get(name)?.saved || "",
  };
  const load = (profile) => {
    const parts = ready("select id, place, body from part where profile = ? order by place").all(profile);
    if (!parts.length) return null;
    const out = {}, seen = new Map();
    for (const { id, place, body } of parts) {
      const table = tables[id], held = JSON.parse(body);
      seen.set("part " + id, [mark(body), place]);
      if (!table || !held) { out[id] = held; continue; }
      const { list } = held, rows = ready(`select id, place, body from ${table} where profile = ? order by place`).all(profile);
      for (const row of rows) seen.set(table + " " + row.id, [mark(row.body), row.place]);
      out[id] = list ? rows.map((row) => JSON.parse(row.body)) : Object.fromEntries(rows.map((row) => [row.id, JSON.parse(row.body)]));
    }
    marks.set(profile, seen);
    return out;
  };
  // All of it or none of it: a crash in the middle leaves what was there before.
  const save = db.transaction((profile, value) => {
    if (!marks.has(profile)) load(profile);
    const before = marks.get(profile) || new Map(), after = new Map();
    let wrote = 0;
    const keep = (table, id, place, item) => {
      const body = JSON.stringify(item), name = table + " " + id, was = before.get(name), now = mark(body);
      if (after.has(name)) throw Error("Two things were saved under one name.");
      after.set(name, [now, place]);
      if (was?.[0] === now && was[1] === place) return;
      if (was?.[0] === now) ready(`update ${table} set place = ? where profile = ? and id = ?`).run(place, profile, id);
      else ready(`insert into ${table} (profile, id, place, body) values (?, ?, ?, ?) on conflict (profile, id) do update set place = excluded.place, body = excluded.body`).run(profile, id, place, body);
      wrote++;
    };
    Object.entries(value).filter(([, item]) => item !== undefined).forEach(([name, item], place) => {
      const table = item && typeof item === "object" && tables[name];
      keep("part", name, place, table ? { list: Array.isArray(item) } : item);
      if (table) entries(item).forEach(([id, one], i) => keep(table, id, i, one));
    });
    for (const name of before.keys()) if (!after.has(name)) {
      const gap = name.indexOf(" ");
      ready(`delete from ${name.slice(0, gap)} where profile = ? and id = ?`).run(profile, name.slice(gap + 1));
      wrote++;
    }
    return { wrote, after };
  });
  return {
    key, files, load,
    // The marks move on only once the save is really in the file.
    save(profile, value) { const { wrote, after } = save.immediate(profile, value); marks.set(profile, after); return wrote; },
    // Small things the app keeps for itself, such as who is signed in.
    get: (name) => { const row = ready("select body from part where profile = '' and id = ?").get(name); return row && JSON.parse(row.body); },
    set: (name, value) => { ready("insert into part (profile, id, place, body) values ('', ?, 0, ?) on conflict (profile, id) do update set body = excluded.body").run(name, JSON.stringify(value)); },
    together: (work) => db.transaction(work).immediate(),
    // A locked copy now, keeping the newest few.
    backup: (reason, keep = 7) => backUp(db, key, dir, reason, keep),
    // At most one a day, in a thread of its own. It resolves to where the copy is, or null when one was made today. A copy
    // dated ahead of the clock does not count.
    async backupIfDue(keep = 3) {
      const now = Date.now(), newest = listBackups(dir).find((one) => !ahead(one, now));
      return newest && now - Date.parse(newest.made) < 86400000 ? null : backUpQuietly(key, dir, "daily", keep);
    },
    check: () => db.pragma("integrity_check", { simple: true }) === "ok",
    // Moves everything in the `-wal` into the file and empties it.
    checkpoint: () => db.pragma("wal_checkpoint(TRUNCATE)"),
    close: () => db.close(),
  };
}

// ---------- Bringing in what was saved before there was a database
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Only real folders and files: a link or junction may lead outside the data folder, so it is never followed, read or deleted.
const realFolder = (at) => fs.lstatSync(at, { throwIfNoEntry: false })?.isDirectory() === true;
const everyFile = (folder) => realFolder(folder) ? fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? everyFile(path.join(folder, entry.name)) : entry.isFile() ? [path.join(folder, entry.name)] : []) : [];
// What the older version left half written when it stopped: a file written beside its real name and not yet renamed over it,
// and the pictures of a scan import that was never saved. It never read them again, and threw the pictures away when it
// started, so they are not the patient's records.
const unfinishedName = (name) => name.endsWith(".tmp") || name.split("/").some((part) => part.startsWith(".waiting-"));
const folders = ["imaging", "requests", "drafts"];
function unfinishedOld(dir) {
  const inside = folders.flatMap((folder) => everyFile(path.join(dir, folder)).filter((at) => unfinishedName(path.relative(dir, at).replaceAll("\\", "/"))));
  return [...["personal", "demo", "jeff", "sessions"].map((name) => path.join(dir, name + ".json.tmp")).filter((at) => fs.lstatSync(at, { throwIfNoEntry: false })?.isFile()), ...inside];
}
// Every old file, what it is called in the store, and when it was saved.
export function oldFiles(dir) {
  const inside = (folder, prefix) => everyFile(path.join(dir, folder)).map((from) => ({ from, name: path.relative(path.join(dir, folder), from).replaceAll("\\", "/") }))
    .filter(({ name }) => !unfinishedName(name)).map(({ from, name }) => ({ from, name: prefix + name }));
  const papers = realFolder(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".scan")).map(({ name }) => name).map((name) => ({ from: path.join(dir, name), name: "paper/" + name.slice(0, -5) })) : [];
  return [...papers, ...inside("imaging", "imaging/"), ...inside("requests", "letter/"), ...inside("drafts", "draft/").filter(({ name }) => name.endsWith(".json"))];
}
const asides = ["personal.json", "demo.json", "sessions.json", "jeff.json"];
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
// The same for a file on the disk, read a little at a time.
function digestOf(from) {
  const sum = createHash("sha256"), bit = Buffer.allocUnsafe(8 * 1048576), fd = fs.openSync(from, "r");
  try { for (let read; (read = fs.readSync(fd, bit, 0, bit.length, null)); ) sum.update(bit.subarray(0, read)); } finally { fs.closeSync(fd); }
  return sum.digest("hex");
}
const savedAt = (from) => fs.statSync(from).mtime.toISOString();
const oldJsons = (dir) => asides.filter((name) => fs.lstatSync(path.join(dir, name), { throwIfNoEntry: false })?.isFile());
const ownJson = (name) => name === "sessions.json" || name === "jeff.json";
// What an older JSON file holds. The older version read a list of sign-ins or of Jeff's answers that it could not read as
// empty, and so does this one. It would not start on records it could not read, and this one moves none of them.
function readOld(dir, name) {
  const bytes = fs.readFileSync(path.join(dir, name));
  let value;
  try { value = JSON.parse(bytes.toString("utf8")); } catch { /* Said below. */ }
  if (value && typeof value === "object" && !Array.isArray(value)) return { bytes, value };
  if (ownJson(name)) return { bytes, value: {} };
  throw new Plain("The older records file " + name + " cannot be read, so nothing was moved into the encrypted file. It was left as it was.");
}
// Copies everything into a new file at its first layout, and reads all of it back to compare. openStore runs it in one
// transaction with the upgrade steps: the JSON files before them, so their records are upgraded like everything else, and the
// files it returns to copy after them, in the newest layout. Each JSON file's fingerprint is kept, so bringIn can tell it came
// in even after the steps changed it.
function copyIn(store, dir) {
  const jsons = oldJsons(dir), found = oldFiles(dir), moved = {};
  if (!jsons.length && !found.length) return;
  for (const name of jsons) {
    const { bytes, value } = readOld(dir, name), profile = name.slice(0, -5), own = ownJson(name);
    if (own) store.set(profile, value);
    else store.save(profile, value);
    if (!same(own ? store.get(profile) : store.load(profile), value)) throw new Plain("The records did not copy over exactly, so nothing was changed.");
    moved[name] = digest(bytes);
  }
  return () => {
    for (const { from, name } of found) if (store.files.putFrom(name, from, savedAt(from)) !== store.files.sum(name)) throw new Plain("A file did not copy over exactly, so nothing was changed.");
    store.set("moved-in", moved);
  };
}
// An unencrypted file is written over before it is deleted, so its words are not left where it was on the disk.
const zeros = Buffer.alloc(1048576);
// A file with more than one name (a hard link) shares its bytes with a file elsewhere, so it is only deleted.
function shred(at) {
  try {
    const { nlink, mode } = fs.lstatSync(at);
    if (nlink !== 1) throw Error("Shared.");
    if (!(mode & 0o200)) fs.chmodSync(at, mode | 0o600);
    const fd = fs.openSync(at, "r+");
    try {
      const { size } = fs.fstatSync(fd);
      for (let done = 0; done < size; ) done += fs.writeSync(fd, zeros, 0, Math.min(zeros.length, size - done), done);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
  } catch { /* It is deleted all the same. */ }
  try { fs.rmSync(at, { force: true }); } catch {
    throw new Plain("A file an older version of throughline left could not be deleted, because another program has it open. Close it, then start throughline again.");
  }
}
const empty = (folder) => {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) if (entry.isDirectory()) empty(path.join(folder, entry.name));
  if (!fs.readdirSync(folder).length) fs.rmdirSync(folder);
};
// Two earlier versions moved the older files into this folder, unencrypted, once they were in the database.
const movedAside = (dir) => path.join(dir, "before-sqlite");
// Once the records opened with { moveIn: true } are upgraded, settles everything an older version left beside them, so nothing
// unencrypted of theirs is left. What came in is checked, put in a locked backup, and only then deleted: a move that stopped
// before that is finished here. Who was signed in goes, and what was never finished is thrown away. The rest was saved after
// the records moved in, or beside records already here, so it is never mixed into them: it is kept whole and encrypted under
// set-aside/ in the store, and said once. What the older version did not make stays where it is.
export function bringIn(store, dir) {
  const places = [dir, ...(realFolder(movedAside(dir)) ? [movedAside(dir)] : [])], known = store.get("moved-in") || {};
  const records = [], done = [], aside = [], unfinished = places.flatMap(unfinishedOld);
  let files = 0;
  for (const at of places) {
    for (const name of oldJsons(at)) {
      const from = path.join(at, name);
      // Who was signed in to an older version is of no use now.
      if (name === "sessions.json") done.push(from);
      else if (at === dir && known[name] === digestOf(from)) { records.push(name); done.push(from); }
      else aside.push(from);
    }
    for (const { from, name } of oldFiles(at)) {
      if (store.files.has(name) && store.files.sum(name) === digestOf(from)) { done.push(from); if (at === dir) files++; }
      else aside.push(from);
    }
  }
  if (!done.length && !aside.length && !unfinished.length) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-"), shown = (from) => path.relative(dir, from).replaceAll("\\", "/");
  store.together(() => {
    const kept = new Set(store.files.list("set-aside/").map(({ name }) => name.replace(/^set-aside\/[^/]+\//, "") + " " + store.files.sum(name)));
    let unsaid = store.get("set-aside-unsaid") || 0;
    for (const from of aside) {
      if (kept.has(shown(from) + " " + digestOf(from))) continue;
      const name = "set-aside/" + stamp + "/" + shown(from);
      if (store.files.putFrom(name, from, savedAt(from)) !== store.files.sum(name)) throw new Plain("A file did not copy over exactly, so nothing was changed.");
      unsaid++;
    }
    store.set("set-aside-unsaid", unsaid);
  });
  if (aside.length || done.some((from) => path.basename(from) !== "sessions.json")) {
    if (!store.check()) throw new Plain("The new file did not pass its check, so the older files were left in place.");
    store.backup("moved-in");
  }
  for (const from of [...done, ...aside, ...unfinished]) shred(from);
  for (const at of places) for (const folder of folders) if (fs.existsSync(path.join(at, folder))) empty(path.join(at, folder));
  if (places.length > 1) empty(movedAside(dir));
  // A large move went through the `-wal`, which keeps its size until it is emptied.
  store.checkpoint();
  const unsaid = store.get("set-aside-unsaid") || 0;
  if (!unsaid) return { records, files };
  store.set("set-aside-unsaid", 0);
  // Only a count: a file's name can say what a scan was of.
  const note = "An older version of throughline left " + (unsaid === 1 ? "1 file" : unsaid + " files") + " here that " + (unsaid === 1 ? "is" : "are") + " not in your records. " + (unsaid === 1 ? "It was" : "They were") + " not added to your records, and " + (unsaid === 1 ? "is" : "are") + " kept, encrypted, inside your records file. The unencrypted copies were deleted.";
  return { records, files, setAside: aside.map(shown), note };
}
