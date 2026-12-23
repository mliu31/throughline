// Tests that the patient's own records help find a hospital they know by a short name,
// and that its online form is offered first.
import test from "node:test";
import assert from "node:assert/strict";
import { contactsOn, findContacts, parsePage } from "./finder.mjs";
import { cluesFrom, officeFor } from "./offices.mjs";
import { bestWay } from "../../../web/src/areas/requests/rules.ts";

test("the patient's own records help find a hospital they know by a short name, and its online form comes first", async () => {
  // Its full name is spelled out on a paper record, and its town is inside a scan.
  const texts = ["Pat Sample, PA\nNorth-Lake Medical Center\nPhone: 608-555-0100"];
  assert.deepEqual(cluesFrom("NLMC", { texts }), { alias: "North-Lake Medical Center", states: [], cities: [] });
  assert.equal(cluesFrom("NLMC", { texts: ["Never Leave My Cat"] }).alias, "", "initials that are not a hospital prove nothing");
  assert.equal(cluesFrom("Northside", { texts }).alias, "");
  assert.deepEqual(cluesFrom("The Scan Place at Elm", { addresses: ["Elm Blvd. Ste. 100,Memphis,TN,US,38138", "9 SAMPLE DR, MADISON, WI 53703 "] }), { alias: "", states: ["TN", "WI"], cities: ["Memphis", "Madison"] });
  const office = (town, phone, street, name = "North Lake Clinics " + town) => town + " Medical Records 608-555-0100 Fax: " + phone + " " + name + " " + street + " " + town + ", WI 53703 ";
  const pages = {
    "https://northlake.example/": '<title>NLMC and Clinics</title><a href="/medical-records">Medical Records</a> North Lake Medical Center',
    "https://northlake.example/medical-records": "<title>Medical Records</title><h1>Medical Records</h1>Send your request. " + office("Aville", "608-555-0101", "1 A St") + office("Bville", "608-555-0102", "2 B St", "North Lake Medical Center") + office("Cville", "608-555-0103", "3 C St"),
    "https://scanplaceelm.com/": '<title>The Scan Place at Elm</title>1 Elm Blvd, Memphis, TN 38138 <a href="/contact">Request Medical Records</a>',
    "https://scanplaceelm.com/contact": "<title>Contact | The Scan Place at Elm</title><h1>Contact</h1>Fax: 608-555-0177 Patients can request medical records by completing the form below.",
  };
  const read = async (url) => { if (!pages[url]) throw Error("no"); return { url, html: pages[url] }; }, known = [{ key: "north lake medical center", state: "", host: "northlake.example", joined: "northlakemedicalcenter" }];
  const found = await officeFor("NLMC", { clues: cluesFrom("NLMC", { texts }), read, known, list: [] }), [fax] = found.contacts;
  assert.equal(found.anyState, undefined);
  // The address printed after a number is that number's, never the next one's.
  assert.deepEqual(fax.options.map(({ to, quote, here }) => [to, quote.match(/(\w+), WI/)[1], here]), [["(608) 555-0101", "Aville", undefined], ["(608) 555-0102", "Bville", true], ["(608) 555-0103", "Cville", undefined]]);
  assert.equal(bestWay({ contacts: found.contacts }).to, "(608) 555-0102");
  // A name alone does not prove a guessed website. The town inside the scan does.
  const alone = { read, known: [], list: [] }, clues = cluesFrom("The Scan Place at Elm", { addresses: ["1 Elm Blvd,Memphis,TN,US,38138"] });
  assert.equal((await officeFor("The Scan Place at Elm", alone)).reason, "site");
  const scans = await officeFor("The Scan Place at Elm", { ...alone, clues });
  assert.deepEqual(scans.contacts.map(({ method, to }) => [method, to]), [["fax", "(608) 555-0177"], ["online form", "https://scanplaceelm.com/contact"]]);
  // Their own form first, then email or fax, and paper only when picked. A late notice cannot go through a form for new requests.
  const request = { contacts: scans.contacts };
  assert.deepEqual([bestWay(request).method, bestWay(request, { kind: "late" }).method, bestWay({ contacts: [] }), bestWay({ ...request, way: { method: "mail", to: "" } }).method], ["online form", "fax", undefined, "mail"]);
  // A form to print is not an online form.
  const printed = parsePage({ url: "https://x.example/medical-records", html: '<h1>Medical Records</h1>Request your records by completing the form below. <a href="/authorization.pdf">Authorization form</a>' });
  assert.deepEqual(contactsOn(printed), []);
  // A form for doctors is not for patients.
  pages["https://sleepwell.example/"] = '<title>Sleepwell</title><a href="/for-physicians/request-medical-records">Request Medical Records</a>';
  pages["https://sleepwell.example/for-physicians/request-medical-records"] = "<title>Request Medical Records</title><h1>Request Medical Records</h1>Request medical records by completing the form below.";
  assert.deepEqual((await findContacts("Sleepwell", { website: "sleepwell.example", read, known: [] })).contacts, []);
  // A company that sells records software is not a hospital.
  pages["https://chartly.example/"] = "<title>Chartly</title><h1>Medical Records Review</h1>Book a demo. Request medical records by email: hello@chartly.example";
  assert.deepEqual((await findContacts("Chartly", { website: "chartly.example", read, known: [] })).contacts, []);
  // The app's own list covers websites too, and the saved page is read again before it is used.
  const list = [{ host: "northlake.example", page: "https://northlake.example/medical-records", contacts: [{ method: "fax", to: "(608) 555-0101", page: "https://northlake.example/medical-records", quote: "Fax: 608-555-0101" }] }], asked = [];
  const listed = await officeFor("Zephyrhill Hospital", { known: [{ key: "zephyrhill hospital", state: "", host: "northlake.example", joined: "zephyrhillhospital" }], list, read: (url) => { asked.push(url); return read(url); } });
  assert.deepEqual([asked, listed.contacts[0].to, listed.anyState], [["https://northlake.example/medical-records"], "(608) 555-0101", true], "a name alone asks the patient to check the place");
});
