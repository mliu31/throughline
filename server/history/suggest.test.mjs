// Which problems a visit may be about, from its own words and what Jeff said.
import test from "node:test";
import assert from "node:assert/strict";

test("a visit is read for what it was about, and a suggestion waits for the patient", async () => {
  const { everyday, hospitalWords, namesFor, passagesOf, pieces, suggest } = await import("./suggest.mjs");
  const visit = { id: "v", title: "Office Visit", date: "2026-05-14", reasons: ["Knee pain"] };
  const html = (text) => [{ available: true, contentType: "text/html", data: Buffer.from(text).toString("base64") }];
  const note = { id: "n", kind: "document", title: "Progress note", text: "Progress note", attachments: html("<style>p{}</style><p>Left knee gives way &amp; swells.</p><p>Ph (608) 555-0100</p><p>ROS: no rash, no fever, no cough</p>") };
  assert.deepEqual(passagesOf(visit, [note]), ["Office Visit\nKnee pain", "Left knee gives way & swells."]);
  // A note that labels its assessment is read there, not in the history copied into it.
  assert.deepEqual(passagesOf({ id: "v", title: "Office Visit" }, [{ ...note, attachments: html("<p>Past Medical History:</p><p>Asthma</p><p>Assessment:</p><p>Meniscus tear</p>") }]), ["Meniscus tear"]);
  assert.equal(passagesOf({ ...visit, encounterStatus: "cancelled" }, [note]).length, 2, "a canceled visit is read too");
  assert.deepEqual(passagesOf({ id: "v", title: "Office Visit" }, []), []);
  assert.ok(pieces("word ".repeat(500)).every((piece) => piece.length <= 700));
  assert.equal(pieces("word ".repeat(500)).join(" ").split(/\s+/).length, 500);

  const chances = { "knee problem": 0.95, "low back pain": 0.8, "asthma": 0.6, "My bad knee": 0.9 };
  const chance = (_, name) => chances[name];
  const ask = (more) => suggest({ visit, passages: ["p"], problems: [], tagged: new Set(), ...more }, chance).map(({ title }) => title);
  assert.deepEqual(ask(), ["Knee problem", "Low back pain"], "an unsure guess is left out");
  assert.deepEqual(ask({ dismissed: ["Knee problem"] }), ["Low back pain"]);
  assert.deepEqual(ask({ passages: [] }), []);
  assert.deepEqual(passagesOf({ id: "v", title: "Office Visit" }, [note], { complaint: "It clicks" }), ["It clicks", "Left knee gives way & swells."]);
  assert.deepEqual(hospitalWords({ diagnoses: ["Adult health examination"], reasons: ["Telehealth", "Knee pain"] }, [{ kind: "condition", title: "Fever" }, note]), ["Fever", "Knee pain"]);
  // With nothing Jeff is sure of, the hospital's own words are the suggestion, once Jeff has read the visit.
  const unsure = (more) => suggest({ visit, words: ["fever"], passages: ["p"], problems: [], tagged: new Set(), ...more }, () => 0.1);
  assert.deepEqual(unsure(), [{ title: "Fever" }]);
  assert.deepEqual([unsure({ read: false }), unsure({ dismissed: ["Fever"] }), unsure({ problems: [{ id: "f", title: "Fever" }], tagged: new Set(["f"]) })], [[], [], []]);
  // Three at most, and an answer never brings up a fourth.
  const many = (more) => suggest({ visit, passages: ["p"], problems: [], tagged: new Set(), ...more },
    (_, name) => ({ "knee problem": 0.95, "asthma": 0.9, "acne": 0.85, "fatigue": 0.8, "anemia": 0.75 })[name]).map(({ title }) => title);
  assert.deepEqual(many(), ["Knee problem", "Asthma", "Acne"]);
  assert.deepEqual(many({ dismissed: ["Asthma"], problems: [{ id: "k", title: "Knee problem" }], tagged: new Set(["k"]) }), ["Acne"]);
  assert.deepEqual(many({ dismissed: ["Knee problem", "Asthma", "Acne"] }), []);
  // The general name is left out beside the one that says more.
  assert.deepEqual(suggest({ visit, passages: ["p"], problems: [], tagged: new Set() }, (_, name) => ({ "thumb problem": 0.8, "hand and finger problem": 0.9 })[name]), [{ title: "Thumb problem" }]);
  // The patient's own words replace the general names. A problem tagged under a general name leaves the other guesses.
  const mine = { id: "m", title: "My bad knee" }, general = { id: "g", title: "Knee Problem" };
  assert.deepEqual(ask({ problems: [mine] }), ["My bad knee"]);
  assert.deepEqual(ask({ problems: [mine], tagged: new Set(["m"]) }), []);
  assert.deepEqual(ask({ problems: [mine], dismissed: ["My bad knee"] }), [], "turning down my own problem does not bring up general ones");
  assert.deepEqual(ask({ problems: [general], tagged: new Set(["g"]) }), ["Low back pain"]);
  assert.deepEqual(ask({ problems: [{ ...mine, resolvedOn: "2020-01-01" }] }), ["Knee problem", "Low back pain"], "a problem that ended before the visit is not suggested");
  assert.equal(namesFor([general, mine]).length, everyday.length + 1);
});
