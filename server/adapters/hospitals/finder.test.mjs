// Tests that a hospital's records office is read from the hospital's own pages by fixed rules.
import test from "node:test";
import assert from "node:assert/strict";
import { belongsTo, contactsOn, findContacts, inPlace, parsePage, readPage } from "./finder.mjs";
import { officeFor } from "./offices.mjs";
import { combine, csvRows, websitesFor } from "./websites.mjs";

test("the records office comes from the hospital's own pages by fixed rules", async () => {
  const at = "https://www.northside.example/patients/medical-records", on = (html, url = at) => contactsOn(parsePage({ url, html }));
  const ways = (html, url) => on(html, url).map((c) => [c.method, c.to, c.note]);
  const head = "<title>Medical Records | Northside Health</title><h1>Medical Records</h1>";
  assert.deepEqual(ways(head + '<p>Phone: 608-555-0100 Fax: <b>608.555.0199</b></p><p>Email requests to <a href="mailto:roi@northside.example?subject=x">our office</a></p><a href="https://www.swellbox.com/northside.html">Request records online</a>'),
    [["email", "roi@northside.example", undefined], ["fax", "(608) 555-0199", undefined], ["online form", "https://www.swellbox.com/northside.html", undefined]]);
  // A phone number, a billing fax, a script and another office's email are not the records office.
  assert.deepEqual(ways(head + "<p>Phone 608-555-0100</p><p>Billing office fax 608-555-0111</p><script>fax 608-555-0122</script><p>marketing@northside.example</p>"), []);
  assert.deepEqual(ways(head + "<p>Fax 608-555-0133. Call 608-555-0144</p>"), [["fax", "(608) 555-0133", undefined]]);
  assert.match(ways(head + "<p>If you are a provider: fax requests to 608-555-0155</p>")[0][2], /providers, not patients/);
  assert.match(ways(head + "<p>East records request fax 608-555-0101</p><p>West records request fax 608-555-0102</p>")[0][2], /2 fax numbers/);
  assert.deepEqual(on(head + "<p>East records request fax 608-555-0101</p><p>West records request fax 608-555-0102</p>")[0].options.map((o) => o.to), ["(608) 555-0101", "(608) 555-0102"]);
  assert.deepEqual(ways(head + "<p>File a discrimination complaint request: USDA, Washington, D.C. 20250, fax (202) 690-7442</p>"), []);
  assert.deepEqual(ways(head + "<p>Records request offices: Phone Fax Address Email Sacred Heart (608) 555-0161 (608) 555-0162</p><p>Records subpoenas: subpoenarecords@northside.example</p>"), [], "a table heading does not make a phone number a fax");
  assert.deepEqual((await findContacts("Northside Health", { states: ["WI"], known: [{ key: "northside health", state: "WI", host: "northside.example", joined: "northsidehealth" }],
    read: async (url) => ({ url, html: url.endsWith("/") ? "<title>Northside Health</title>Wisconsin<a href='/school/academics/health-information-management'>Health Information Management</a>" : "<title>Health Information Management</title>him@northside.example" }) })).contacts, [], "a degree program is not a records office");
  const hidden = Buffer.from([7, ...Buffer.from("him@northside.example").map((byte) => byte ^ 7)]).toString("hex");
  assert.deepEqual(ways(head + '<a href="/cdn" data-cfemail="' + hidden + '">[email&#160;protected]</a>')[0][1], "him@northside.example");
  const forms = [1, 2].map((n) => '<a href="https://portal.vrcnetwork.net/' + n + '">Open Medical Records Portal</a>').join("");
  assert.deepEqual(ways(head + forms).map(([method, to]) => [method, to]), [["online form", at]], "several forms lead to the page that lists them");

  // A website must say the hospital's name and place before it is trusted.
  const home = (title, text = "") => parsePage({ url: "https://x.example/", html: "<title>" + title + "</title>" + text });
  assert.deepEqual([["HonorHealth - All of us", "Honor Health"], ["Tower Behavioral Health", "Tower Health"], ["Brooklyn College", "Brooklyn Health"], ["Scheurer Hospital | Home", "Scheurer"], ["Casino slots", "Lowcountry Pediatrics"]]
    .map(([title, name]) => belongsTo(home(title), name)), [true, false, false, true, false]);
  // A town or a region in the title is not the hospital's name.
  assert.equal(belongsTo(home("Summit Oaks Hospital | Summit, New Jersey"), "Summit Health"), false);
  assert.equal(belongsTo(home("Trinity Health Of New England"), "Trinity Health"), false);
  assert.equal(belongsTo(home("Children's Healthcare of Atlanta"), "Children's Healthcare of Atlanta"), true);
  // A namesake in another state is refused, whatever else it mentions.
  const placed = (text, states, cities = []) => inPlace({ text, title: "", raw: text }, states, cities);
  assert.equal(placed("1 Example Ave, Minot, ND 58701. Visit us in Holland, Michigan", ["MI"], ["Holland"]), false);
  assert.equal(placed("Our doctors: Pat Sample, MD", ["MD"]), false);
  assert.equal(placed("1 Example Ave, Baltimore, MD 21201", ["MD"]), true);
  const formFrom = (link) => contactsOn(parsePage({ url: "https://www.example.org/medical-records", html: "<h1>Medical Records</h1>" + link })).find((item) => item.method === "online form")?.to;
  assert.equal(formFrom('<a href="https://x.formstack.com/forms/gifts">Community Donations Request</a>'), undefined);
  assert.equal(formFrom('<a href="https://x.formstack.com/forms/records">Request Medical Records</a>'), "https://x.formstack.com/forms/records");
  assert.equal(formFrom('<a href="https://www.scanstat.com/">https://www.scanstat.com/</a>'), undefined);
  const pages = {
    "https://northside.example/": '<title>Northside Health</title><a href="/patients">For Patients</a> Madison, WI 53703',
    "https://northside.example/patients": '<title>Patients</title><a href="/medical-records">Medical Records</a><a href="https://evil.example/medical-records">Medical Records</a>',
    "https://northside.example/medical-records": head + "Fax: 608-555-0199",
  };
  const asked = [], read = async (url) => { asked.push(url); if (!pages[url]) throw Object.assign(Error("no"), { refused: url.includes("refused") }); return { url, html: pages[url] }; };
  const known = combine([["Northside Health", "WI", "northside.example"], ["Refused Clinic", "WI", "http://refused.example"], ["Facebook Clinic", "WI", "facebook.com/x"]]).map(([key, state, host]) => ({ key, state, host, joined: key.replace(/ /g, "") }));
  assert.equal(known.length, 2);
  const found = await findContacts("Northside Health", { states: ["WI"], read, known });
  assert.deepEqual([found.contacts.map((c) => c.to), found.site, found.page], [["(608) 555-0199"], "northside.example", "https://northside.example/medical-records"]);
  assert.ok(!asked.some((url) => url.includes("evil")), "only the hospital's own pages are read");
  assert.deepEqual(await findContacts("Northside Health", { states: ["TX"], read, known }), { contacts: [], site: "", reason: "site" }, "the same name in another state is another hospital");
  assert.deepEqual(await findContacts("Refused Clinic", { states: ["WI"], read, known }), { contacts: [], site: "refused.example", reason: "refused" });
  assert.deepEqual(websitesFor("Main Office", ["WI"], [], [{ key: "main office", state: "WI", host: "x.example", joined: "mainoffice" }]), [{ host: "x.example", sure: false, placed: true }], "a name with only shared words proves nothing by itself");

  // A saved office is read again. When its page changed, the website is searched afresh.
  const list = [{ name: "Northside Health", issuer: "", page: "https://northside.example/medical-records", contacts: found.contacts }];
  asked.length = 0;
  assert.equal((await officeFor("northside health", { read, known, list })).contacts[0].to, "(608) 555-0199");
  assert.equal(asked.length, 1);
  pages["https://northside.example/medical-records"] = head + "Fax: 608-555-0177";
  assert.equal((await officeFor("Northside Health", { read, known, list })).contacts[0].to, "(608) 555-0177");
  assert.deepEqual(csvRows('a,b\r\n"x, ""y""",2\r\n'), [{ a: 'x, "y"', b: "2" }]);
  for (const bad of ["https://127.0.0.1/", "https://[::1]/", "https://localhost/", "https://example.com:8443/"]) await assert.rejects(readPage(bad), undefined, bad);
});
