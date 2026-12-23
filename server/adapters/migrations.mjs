// Every change to how the records are kept, in order. Each runs once, in one transaction with the others, after the file is
// backed up. A migration is frozen once it ships: it imports nothing from the app, so a later change to the app cannot change
// what it does to someone's records. To change the layout again, add the next one at the end. Never edit one that shipped.
//
// Each gets { db, profiles, load, save }: the SQLite connection, the workspaces kept in the file, and the store's own load
// and save for one workspace.
export const migrations = [
  {
    version: 2,
    about: "One-time repairs that used to run on every start",
    up({ profiles, load, save }) {
      // The vendors' test systems were once named after the vendor.
      const renamed = { epic: ["Epic sandbox", "Epic Hospital System"], athena: ["athenahealth sandbox", "Test health system"] };
      for (const profile of profiles) {
        const db = load(profile);
        if (!db) continue;
        let changed = false;
        for (const [key, [was, now]] of Object.entries(renamed)) {
          const source = db.sources?.[key];
          if (source?.name === was) { source.name = now; source.sandbox = true; changed = true; }
        }
        // Imports saved before a file the source never had was told apart from one it failed to send.
        for (const n of db.nodes || []) for (const a of n.attachments || []) {
          if (!a.available && !a.absent && /^The source sent no file/.test(a.reason || "")) { a.absent = true; changed = true; }
        }
        if (changed) save(profile, db);
      }
    },
  },
  {
    version: 3,
    about: "Drop columns and indexes that nothing reads",
    up({ db }) {
      db.exec(`drop index if exists record_by_date; drop index if exists record_by_kind; drop index if exists record_by_source;
        drop index if exists link_from; drop index if exists link_to;
        alter table record drop column kind; alter table record drop column source; alter table record drop column date; alter table record drop column title;
        alter table link drop column a; alter table link drop column b; alter table link drop column label;`);
    },
  },
  {
    version: 4,
    about: "Keep Jeff's answers for each workspace, under the model that gave them",
    up({ db }) {
      // One list of answers was shared by every workspace, with no word of which model gave them, and a passage Jeff could not
      // read was saved as a "no". They go to the personal workspace marked as from an unknown model: they are shown until a
      // Jeff that says who it is reads there, and that one reads every visit again. Nothing is kept for the other workspaces.
      const row = db.prepare("select body from part where profile = '' and id = 'jeff'").get();
      if (!row) return;
      const { due, ...answers } = JSON.parse(row.body) || {};
      const kept = { model: null, answers, failed: {}, ...(Array.isArray(due) && due.length && { due }) };
      db.prepare("insert into part (profile, id, place, body) values ('', 'jeff:personal', 0, ?) on conflict (profile, id) do update set body = excluded.body").run(JSON.stringify(kept));
      db.prepare("delete from part where profile = '' and id = 'jeff'").run();
    },
  },
  {
    version: 5,
    about: "Each search's coverage as a typed value instead of a line of text",
    up({ profiles, load, save }) {
      // "2 of 3 retrieved · incomplete (403, lookup limit reached)" becomes
      // { got: 2, of: 3, complete: false, reasons: [{ code: "http", status: 403 }, { code: "limit" }] }.
      const named = { "read error": "unreadable", "lookup limit reached": "limit", "order and referral access not configured": "not-configured" };
      const typed = (line) => {
        const [, got = "0", of] = /^(\d+)(?: of (\d+))? retrieved/.exec(line) || [];
        const said = /incomplete \((.*)\)/i.exec(line)?.[1];
        const reasons = (said ? said.split(", ") : []).map((part) => {
          if (/^\d{3}$/.test(part)) return { code: "http", status: Number(part) };
          const unclear = /^(\d+) not read: no clear patient$/.exec(part);
          return unclear ? { code: "no-patient", count: Number(unclear[1]) } : { code: named[part] || "unreadable" };
        });
        // Only "12 retrieved" or "2 of 3 retrieved", with nothing after it, came back whole. Anything else ("failed", "",
        // "2 retrieved · incomplete") did not, for a reason that cannot be read.
        if (!reasons.length && !/^\d+(?: of \d+)? retrieved$/.test(line)) reasons.push({ code: "unreadable" });
        return { got: Number(got), ...(of === undefined ? {} : { of: Number(of) }), complete: !reasons.length, reasons };
      };
      for (const profile of profiles) {
        const db = load(profile);
        if (!db) continue;
        let changed = false;
        for (const source of Object.values(db.sources || {})) {
          for (const [name, line] of Object.entries(source.coverage || {})) {
            if (typeof line !== "string") continue;
            source.coverage[name] = typed(line);
            changed = true;
          }
        }
        if (changed) save(profile, db);
      }
    },
  },
  {
    version: 6,
    about: "Keep a large file in pieces",
    up({ db }) {
      // SQLite keeps at most 1,000,000,000 bytes in one value, and a scan can be larger. A file's first piece stays in `file`,
      // with its whole size, so every file kept before is still whole. The rest go here, numbered from 1.
      db.exec("create table piece (name text not null, n integer not null, data blob not null, primary key (name, n))");
    },
  },
];
