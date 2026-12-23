// Tests how a file of any kind is named when it is kept and when it is handed back.

import test from "node:test";
import assert from "node:assert/strict";
import { fileNameOf, otherFile, paperName, shownInBrowser } from "./kept-file.mjs";

test("a file the app cannot show keeps its ending beside its title", () => {
  assert.deepEqual(paperName("Visit note.PDF", "application/pdf"), { title: "Visit note" });
  assert.deepEqual(paperName("2025.03.04 - scan (upper jaw).STL", otherFile), { title: "2025.03.04 - scan (upper jaw)", ending: "stl" });
  assert.deepEqual(paperName("notes", otherFile), { title: "notes" }, "a name with no ending is the whole title");
  assert.deepEqual(paperName("page.pdf", otherFile), { title: "page", ending: "pdf" }, "the bytes decide what a file is, not its name");
  assert.deepEqual([shownInBrowser("image/jpeg"), shownInBrowser(otherFile), shownInBrowser("text/html"), shownInBrowser(undefined)], [true, false, false, false]);
});

test("a kept file is handed back under a name a computer can hold", () => {
  assert.equal(fileNameOf({ title: "2025.03.04 - scan (upper jaw)", ending: "stl" }), "2025.03.04 - scan (upper jaw).stl");
  assert.equal(fileNameOf({ title: "left/right: \"bite\"?", ending: "stl" }), "left right bite.stl");
  assert.equal(fileNameOf({ title: "", ending: "../x" }), "file", "an ending that is not one is left off");
});
