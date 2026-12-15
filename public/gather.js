// The one button: sign in to each portal once, and throughline does the rest.
import { doneButton, esc } from "./icons.js";

const count = (number, noun) => number.toLocaleString("en-US") + " " + noun + (number === 1 ? "" : "s");

export function gatherScreens({ api, modal, action, iconButton, fmt, note, reload, dialog, state, confirmImport, requestRecords }) {
  const run = () => state().gather;
  // A finished import says what came in, one fact per line.
  const counts = (item) => {
    const added = item.added || 0, refreshed = (item.records || 0) - added;
    return [count(added, "new record"), refreshed && count(refreshed, "record") + " refreshed",
      item.incomplete && "Some records were held back"].filter(Boolean);
  };
  const result = (item) => item.status === "done" ? '<ul class="gathercounts">' + counts(item).map((line) => "<li>" + esc(line) + "</li>").join("") + "</ul>"
    : "<span>" + esc({ waiting: "Waiting", signing: "Sign-in not finished", importing: "Importing…", confirm: "Needs your check", skipped: "Skipped", failed: item.message }[item.status]) + "</span>";
  const list = () => '<ul class="gatherlist">' + run().items.map((item) => '<li class="' + item.status + '"><strong>' + esc(item.name) + "</strong>" + result(item) + "</li>").join("") + "</ul>";
  const openRequest = (name) => (state().recordRequests || []).some((r) => !r.done && r.hospital.toLowerCase() === name.toLowerCase());

  // Pick one health system, or all of them. A refresh that was left halfway can be started again here.
  function choose() {
    const db = state(), sources = Object.entries(db.sources), ready = sources.filter(([key]) => db.configured[key]).map(([key]) => key), going = run() && !run().finished ? run().items : [];
    modal("Refresh data", (!sources.length ? "<p>Add a hospital or clinic first.</p>" + action("Add data", "addData", "plus", "btn primary")
      : '<ul class="refreshlist">' + sources.map(([key, source]) => {
        const check = going.some((item) => item.id === key && item.status === "confirm");
        return "<li><div><strong>" + esc(source.name) + "</strong><small>" + esc(check ? "Waiting for you to check the patient name" : source.lastSync ? "Imported " + fmt(source.lastSync.slice(0, 10), true) : "Not imported yet") + "</small></div>" +
          (check ? action("Check it", "gatherNext", "", "btn") : db.configured[key] ? iconButton((source.lastSync ? "Refresh " : "Connect ") + source.name, "gatherOnly", "refresh", key)
            : "<small>No portal connection</small>") + "</li>";
      }).join("") + "</ul>" + (ready.length ? ""
        : "<p>throughline cannot open your portals because it has no client ID. Add EPIC_CLIENT_ID or ATHENA_CLIENT_ID to the .env file in the throughline folder, then restart it.</p>")));
    if (ready.length) dialog.querySelector(".dialoghead h2").insertAdjacentHTML("afterend", action("All", "gatherAgain", "refresh", "btn primary refreshevery", JSON.stringify(ready)).replace("<button", '<button title="Refresh all" aria-label="Refresh all"'));
  }

  // Opens whatever comes next. The page leaves for the portal here.
  async function advance(body = {}) {
    const { url, confirm } = await api("gather-next", body);
    if (url) return void location.assign(url);
    await reload();
    if (confirm) return confirmImport(confirm);
    show();
  }
  const failure = (error) => {
    const line = dialog.querySelector(".error");
    if (dialog.open && line) line.textContent = error.message; else note(error.message);
  };
  let timer;
  const current = () => run()?.items.find((item) => ["signing", "importing", "confirm"].includes(item.status)) || run()?.items.find((item) => item.status === "waiting");
  // Moves a run along by itself. The banner shows where it is.
  function show() {
    if (dialog.open) dialog.close();
    follow();
  }
  function follow() {
    clearTimeout(timer);
    if (!run()) return note("That refresh has ended. Choose Refresh data to start again.");
    if (run().finished) return summary();
    const at = current();
    if (at.status === "waiting") timer = setTimeout(() => advance().catch(failure), 1500);
    if (at.status === "importing") timer = setTimeout(() => reload().then(() => run() && follow()).catch(failure), 2000);
  }
  function summary() {
    const { items } = run(), db = state();
    const ask = items.filter((item) => item.status !== "skipped" && !db.sources[item.id]?.sandbox && !openRequest(item.name) && (db.missingScans[item.id] || item.incomplete || item.status !== "done")).map((item) => item.id);
    const again = items.filter((item) => item.status !== "done").map((item) => item.id), scans = items.reduce((sum, item) => sum + (db.missingScans[item.id] || 0), 0);
    // A test system is no real hospital, so there is no one to ask for its images.
    const tested = items.every((item) => !db.missingScans[item.id] || db.sources[item.id]?.sandbox);
    modal("Your records", list() + (scans ? "<p>" + esc(scans === 1 ? "1 record was a scan report" : scans.toLocaleString("en-US") + " records were scan reports") + " without the actual imaging. Portal connections send the written report but not the image files" +
      (tested ? ". This is a test system, so there is no hospital to request them from."
        : ask.length ? ", so ask the hospital for them by letter."
        : ". Your pending records request already asks for them.") + "</p>" : "") +
      '<div class="formactions">' + (ask.length ? action("Request records", "gatherRequest", "brief", "btn primary", JSON.stringify(ask)) : "") +
      (again.length ? action("Try again", "gatherAgain", "refresh", "btn", JSON.stringify(again)) : "") + doneButton("gatherDone") + "</div>");
  }
  const begin = async (sources) => {
    await api("gather-start", { sources });
    await advance();
  };
  const banner = () => {
    if (!run() || run().finished) return "";
    const { items } = run(), at = current(), done = items.filter((item) => !["waiting", "signing", "importing", "confirm"].includes(item.status)).length;
    const words = { waiting: "Opening " + at.name, signing: "Sign-in to " + at.name + " is not finished", importing: "Importing from " + at.name, confirm: "Waiting for you to check the patient name from " + at.name }[at.status];
    const moving = ["waiting", "importing"].includes(at.status);
    // The circle fills as portals finish. Pointing at it turns it into an X.
    return '<div class="gatherbar"><p role="status"><strong>Refreshing your data.</strong> ' + esc(words) + ". " + done + " of " + items.length + ' done.</p><button class="gatherring' + (moving ? " moving" : "") + '" data-act="gatherStop" aria-label="Cancel refresh" title="Cancel refresh">' +
      '<svg viewBox="0 0 36 36" width="32" height="32" aria-hidden="true"><circle class="track" cx="18" cy="18" r="14"/><circle class="arc" cx="18" cy="18" r="14" pathLength="100" stroke-dasharray="' + Math.max(12, Math.round(100 * done / items.length)) + ' 100"/><path class="cross" d="m13 13 10 10m0-10-10 10"/></svg></button></div>';
  };
  return {
    banner, show, follow,
    actions: {
      gather: choose,
      gatherNext: () => advance(),
      gatherSkip: (id) => advance({ skip: id }),
      gatherOnly: (id) => begin([id]),
      gatherAgain: (ids) => begin(JSON.parse(ids)),
      async gatherStop() {
        clearTimeout(timer);
        await api("gather-stop", {});
        await api("gather-clear", {});
        await reload();
        note("Refresh cancelled. Anything already imported is still here.");
      },
      // Closes this summary first, so the letter opens on the Records page, not on top of it.
      async gatherRequest(ids) {
        await api("gather-clear", {});
        dialog.close();
        await reload();
        requestRecords(ids);
      },
      async gatherDone() {
        await api("gather-clear", {});
        dialog.close();
        await reload();
      },
    },
  };
}
