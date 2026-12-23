// Tests that a request whose name or birth date differs from the patient's own records is noticed.

import test from "node:test";
import assert from "node:assert/strict";
import { onRecord, whoseText } from "./identity.mjs";
import { mismatch } from "../../web/src/areas/requests/rules.ts";

test("a request that does not match the patient's records is noticed", () => {
  const read = (text) => whoseText(text, "2026-12-19");
  assert.deepEqual(read("Lakeside\nName: Pat Quinn Sample | DOB: 12/20/1990 | Legal Name: Pat\nProvider Name: Ann Lee"), { name: "Pat Quinn Sample", birthDate: "1990-12-20" });
  assert.deepEqual(read("PATIENT NAME: SAMPLE, PAT    AGE: 22\nDate of Birth: December 20, 1990"), { name: "Pat Sample", birthDate: "1990-12-20" });
  assert.deepEqual(read("Provider Name: Ann Lee\nDOB: 1/2/1990 mother DOB: 3/4/1960"), { name: "", birthDate: "" }, "two birth dates on one page settle nothing");
  const say = (hospital, name, birthDate) => ({ hospital, name, birthDate });
  const record = onRecord([say("A", "PAT SAMPLE", "1990-12-20"), say("A", "PAT SAMPLE", "1990-12-20"), say("B", "Pat Quinn Sample", "1990-12-20"), say("C", "Sam Other", "1960-03-04")]);
  assert.deepEqual(record, { name: "Pat Quinn Sample", birthDate: "1990-12-20" });
  assert.equal(onRecord([say("A", "Pat Sample", "1990-12-20"), say("B", "Pat Sample", "1990-02-20")]).birthDate, "", "a tie says nothing");
  assert.deepEqual(onRecord([]), { name: "", birthDate: "" });
  const check = (name, birthDate, otherNames = "") => mismatch({ name, birthDate, otherNames }, record);
  for (const name of ["Pat Sample", "pat q. sample", "Patricia Sample", "Pát Sample Jr."]) assert.equal(check(name, "1990-12-20"), undefined, name);
  assert.equal(check("Pat Newname", "1990-12-20", "Sample"), undefined, "an earlier name listed under other names is fine");
  assert.deepEqual(check("ps", "1990-12-20"), { name: "Pat Quinn Sample", birthDate: "" });
  assert.deepEqual(check("Pat Sample", "1990-01-20"), { name: "", birthDate: "1990-12-20" });
  assert.equal(mismatch({ name: "Pat", birthDate: "1990-01-20" }, undefined), undefined);
});
