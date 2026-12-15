// The form for adding a paper record. A PDF or a photo fills in what its own labels say. The patient checks it before saving.
import { esc } from "./icons.js";

const same = (name) => String(name || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const nouns = { date: "dates", who: "clinicians", where: "places" };
export function paperScreen({ modal, form, field, input, textarea, sourceField, problemSelect, dialog, fmt, state }) {
  const note = (name) => '<div class="papernote" data-paper="' + name + '"></div>';
  function open() {
    modal("Add paper record", form("scan",
      field("file", "PDF, PNG or JPEG · up to 10 MB", '<input type="file" accept=".pdf,.png,.jpg,.jpeg" required name="file">') + '<p class="papernote" role="status" data-paper="status"></p>' +
      field("title", "Record title", input("title")) +
      sourceField() + note("where") +
      field("practice", "Clinician (optional)", input("practice", "", "text", false)) + note("who") +
      field("date", "Record date", input("date", "", "date")) + note("date") +
      field("text", "Source excerpt (optional)", textarea("text", "", false)) +
      field("problem", "Related problem", problemSelect()), "Add record"));
  }
  // What the file filled in, by field. A value the patient typed is never replaced.
  let filled = {}, found = {}, turn = 0, reading;
  const box = (name) => dialog.querySelector('[data-form="scan"] [data-paper="' + name + '"]');
  const inputs = () => dialog.querySelector('[data-form="scan"]').elements;
  const get = { date: () => inputs().date.value, who: () => inputs().practice.value, where: () => inputs().site.value === "new" ? inputs().siteName.value : inputs().site.value };
  const set = {
    date: (value) => { inputs().date.value = value; },
    who: (value) => { inputs().practice.value = value; },
    where(value) {
      const known = value && Object.entries(state().sources).find(([, source]) => same(source.name) === same(value))?.[0], none = Object.keys(state().sources).length ? "" : "new";
      inputs().site.value = known || (value ? "new" : none);
      inputs().siteName.value = known ? "" : value;
    },
  };
  const untouched = (name) => !get[name]() || get[name]() === filled[name];
  function fill(name, choice) {
    set[name](choice.value);
    filled[name] = get[name]();
    show(name);
  }
  function show(name) {
    const choices = found[name] || [], used = choices.length === 1 && !choices[0].unsure ? choices[0] : choices.find(({ value }) => value === filled[name + "Choice"]);
    const from = (choice) => (choice.scanned ? "Read from the picture on page " : "Page ") + choice.page + ": “" + choice.line + "”";
    const asks = choices.length > 1 || choices[0]?.unsure;
    box(name).innerHTML = asks ? "<p>" + (choices.length > 1 ? "The file has " + (choices.length === 5 ? "several" : choices.length) + " " + nouns[name] + ". Choose the right one." : "This was hard to read. Choose it if it matches the page.") + "</p><div>" + choices.map((choice, i) =>
      '<button type="button" class="btn" data-paperpick="' + name + '" data-val="' + i + '" aria-pressed="' + (choice === used) + '"><span>' + esc(name === "date" ? fmt(choice.value, true) : choice.value) + "</span><small>" + esc(from(choice) + (choice.unsure && choices.length > 1 ? " Hard to read." : "")) + "</small></button>").join("") + "</div>"
      : used ? "<p>" + esc(from(used)) + "</p>" : "";
  }
  async function read(file) {
    reading?.abort();
    reading = new AbortController();
    const mine = ++turn, stop = reading.signal, status = box("status"), current = () => mine === turn && dialog.open && status.isConnected;
    // Another file starts over, but keeps what the patient typed.
    for (const name of ["date", "who", "where"]) {
      if (filled[name] && untouched(name)) set[name]("");
      box(name).innerHTML = "";
    }
    filled = {};
    found = {};
    status.className = "papernote";
    status.textContent = "";
    if (!file) return;
    const say = (text, warning) => { status.textContent = text; status.classList.toggle("scanwarning", !!warning); };
    if (file.size > 10 * 1024 * 1024) return say("Choose a file under 10 MB.", true);
    say("Reading the file on this computer. A scan or photo can take a minute…");
    let answer;
    try {
      const res = await fetch("/api/paper-read", { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file, signal: stop });
      answer = await res.json();
      if (!res.ok) throw Error(answer.error);
    } catch (error) {
      // The file may be fine. The app is what did not answer.
      if (current()) say("The file was not read. Reload this page and try again. " + (error.message || ""), true);
      return;
    }
    if (!current()) return;
    if (answer.problem) return say({ wordless: "No words could be made out. A sharper, brighter picture may work. You can still add this one. Type the details below.", locked: "This PDF is locked with a password, so it cannot be read. Type the details below." }[answer.problem] ||
      "This file could not be read. Type the details below.");
    found = answer;
    const names = ["where", "who", "date"], any = names.some((name) => answer[name].length);
    for (const name of names) {
      if (answer[name].length === 1 && !answer[name][0].unsure && untouched(name)) fill(name, answer[name][0]); else show(name);
    }
    say((any ? answer.scanned ? "These words were read from a picture, so some may be wrong. Check them against the page." : "Check what the file says before you add it." : "No labelled date, clinician or place was found. Type the details below.") +
      (answer.read < answer.pages ? " Only the first " + answer.read + " of " + answer.pages + " pages were read." : "") + (answer.otherPerson ? " The birth date in this file is different from yours. Only add it if it is yours." : ""), answer.otherPerson);
  }
  dialog.addEventListener("change", (e) => {
    if (e.target.name === "file" && e.target.closest('[data-form="scan"]')) read(e.target.files[0]);
  });
  dialog.addEventListener("click", (e) => {
    const button = e.target.closest("[data-paperpick]");
    if (!button) return;
    const name = button.dataset.paperpick, choice = found[name][Number(button.dataset.val)];
    filled[name + "Choice"] = choice.value;
    fill(name, choice);
    box(name).querySelector('[aria-pressed="true"]').focus();
  });
  // Closing the form stops the reading.
  dialog.addEventListener("close", () => reading?.abort());
  return { open };
}
