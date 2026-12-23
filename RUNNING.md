# throughline

A local, single-patient health atlas for any health system on Epic or athenahealth, plus scans and paper records. The browser and read-only MCP server use the same dated records, source identifiers, and relationships.

## Run

Use Node.js 22.13 or later. The workspace serves D3 locally.

```powershell
npm.cmd install --ignore-scripts
npm.cmd run viewer
npm.cmd start
```

Open the private workspace at the address `npm start` prints (`http://localhost:5173/?open=…`). Each address works once and the next is printed in its place; a session it opens lasts until a day unused or a week in all. Run `npm.cmd test` for the fixture integration suite. Set `PORT` and `SHARE_PORT` to change the two listener ports.

The initial workspace is synthetic. Select the profile at the bottom of the sidebar to switch between the sample, a separate personal workspace and, with `SMART_ENV=sandbox`, the Test Patient workspace. The vendors' test systems are signed in to only from Test Patient, so their made-up patients never mix with your records. The site names in the sample identify the integration targets. The clinicians, visits, results, and statements are invented.

The personal workspace starts with [Records](http://localhost:5173/records). Health systems with dated visits appear newest first, based on the latest visit at each system. Each system's visits appear newest first by default. Confirming an import saves the returned FHIR resources and available document attachments in the active profile under `ASTER_DATA`. The view reads that local copy. Records with an encounter reference appear under that visit, even when the source withholds the visit details. A later result can also appear under the ordering visit when the result references an imported order. Records without a supported visit link stay available in the Timeline under **Not Linked to a Visit**. **Records** lists each search or read made to a source, with a card for every record it returned, and marks what failed or came back partial. Records the source refused to this login are listed once, under **Refused by** its name, with its answer. Searches that found nothing are not listed.

## Try the case

1. The map opens with all problems in view. The small dots over a problem are what is on its chart. A bigger one between problems is an explanation, or something two problems share. Click a problem, or tick one under **My Problems**, to see its own chart: what happened, visits, explanations, scans and what was tried, in the order they happened. Click anything on it for the words in the records behind it, to say whether it helped, or to open the record. **To Check** asks once about what the records leave open. **Records Not on the Chart** lists the rest, with the reason. Everything on the map comes from `/api/events` (`schema.mjs`).
2. Choose **Dizziness on standing** on the map and press **Make Report**. It is one or two pages about that problem for a doctor: what happened, results, explanations, what was tried and visits, each with its date and source. The chart records a 10 mg prescription. The patient reports taking 5 mg. The two assessments consider different explanations and leave the cause open.
3. Write the reason for the visit, a short summary and your questions on the page itself, then **Print** it or save it as a PDF. **Share** appears once `SHARE_BASE_URL` is a public address, because a link that only opens on this computer cannot reach a doctor. Links made before are under **Shared Links**, where each can be revoked.
4. **My Health** shows your events **By Problem** (the map) or **By Date** (the Timeline), switched under its title beside **Add Entry**. Add Entry accepts a problem before a diagnosis or system is known, and a note ahead of a visit. **By Date** lists the same events as the map, oldest first, 20 to a page. Open **Not Linked to a Visit** at its end to link a record to a visit.
5. Under **Records → Add Data → Import Data**, choose **Paper Record** to import a PDF, JPEG, or PNG and optionally transcribe a source excerpt. The original scan is retained. Choose the hospital it came from, or name a new one. The file is kept under that source with an **Imported manually** tag. Open any record and pick another hospital in **Health system**, such as the clinic that ordered it. **Show locally** opens where the record is saved.

## Connection evidence

Public SMART discovery returned authorization and token endpoints with S256 PKCE at all four endpoints below. The local test suite covers both vendors with mocks. On December 11, 2026, an authenticated Epic sandbox import saved 299 unique records for a synthetic patient. That import used the narrower authorization request `launch/patient patient/Patient.read` after the initial request failed. The default request later reached sign-in, but the reconnect ended before a second import. Both production reads remain unverified. On December 15, 2026, an athenahealth preview import through the shared server saved 938 records for its test patient (see below).

| Target | SMART discovery | Clinical data used in this build |
| --- | --- | --- |
| UW Health, Madison | [Production metadata](https://epicproxy.hosp.wisc.edu/FhirProxy/api/FHIR/R4/.well-known/smart-configuration) and [Epic sandbox metadata](https://fhir.epic.com/interconnect-fhir-oauth/api/FHIR/R4/.well-known/smart-configuration) responded | Epic sandbox import included 5 visits and 5 clinical notes. The medication search returned HTTP 400. |
| Campbell Clinic Orthopaedics, Memphis | [Production metadata](https://api.platform.athenahealth.com/1366/brand/1/csg/21/fhir/r4/.well-known/smart-configuration) and [athenahealth preview metadata](https://api.preview.platform.athenahealth.com/fhir/r4/.well-known/smart-configuration) responded | Synthetic athenahealth-shaped FHIR and assessment text |

The Epic directory lists UW Health under organization 827. The federal Lantern organization feed lists Campbell Clinic East Memphis, Germantown, and Collierville at athena practice 1366, brand 1, chart-sharing group 21. The connector uses this site-specific audience and checks the returned production patient context before reading clinical data. [Epic endpoint directory](https://open.epic.com/MyApps/endpoints) · [Lantern organization directory](https://lantern.healthit.gov/?tab=downloads_tab) · [Campbell Clinic patient portal](https://www.campbellclinic.com/about-campbell-clinic/patient-portal/) · [athenahealth patient IDs](https://docs.athenahealth.com/api/fhir-r4/patient)

### One athenahealth sign-in for every practice

athenahealth runs one FHIR server for all of its practices, and each practice also has its own address. **Records → Add Data → Health System → athenahealth** signs in at the shared server. The patient chooses a chart, and the app files it under the practice named in the patient ID. After each import, the app says where the records came from and offers another athenahealth practice or an Epic hospital. Each practice's own **Connect** button still works.

Checked on December 15, 2026, in athenahealth's preview, with its published PHR test patient (Jake Medlock, practice 80000) and this app's preview client:

| Question | Answer | Evidence |
| --- | --- | --- |
| Can a patient app use the shared server as `aud`? | Yes | **Verified.** Sign-in with `aud=https://api.preview.platform.athenahealth.com/fhir/r4` returned a code and a token. The production shared server and Campbell Clinic's own address answer discovery with the same sign-in server, token endpoint and keys. **Docs:** `aud` may name a practice, brand or group, "or none of the above to indicate a global login". |
| Does athenahealth show a chart picker? | Yes | **Verified.** After sign-in, a page titled "Select a health record" lists the charts linked to the login, under each organization's name. The test login has one chart, so a list from several practices was not seen. The page also said it "Could not confirm access to additional health records." **Docs:** not described. |
| Is the token for one patient at one practice? | Yes | **Verified.** The token response held `patient: a-80000.E-14545`, `ah_practice: a-1.Practice-80000` and `ah_brand: a-80000.Brand-0`. The access token names the shared server as its audience. **Docs:** patient IDs are `a-{practiceid}.E-{enterpriseid}`, and a standalone launch returns one `patient`. |
| Does a token from the shared server read at a practice's own address? | Unknown | **Verified:** a token from the shared server reads the chart at the shared server (938 records, below). **Not verified:** reads at a practice's own address, which the app never makes with that token. **Docs:** the shared server serves data for every practice and is the certified (g)(10) address. |
| Does a second sign-in reuse the session? | Yes, for 10 idle minutes | **Verified.** Six later sign-ins in the same browser skipped the password and went straight to the chart picker. **Docs:** the login session ends after 10 minutes of idle time, and the logout endpoint ends it sooner. |

A practice's own address narrows the picker to that organization. With `aud` set to `https://api.preview.platform.athenahealth.com/80000/brand/1/csg/1/fhir/r4`, the same login was told it has no records there.

**Why the first preview sign-ins failed.** Any request with a resource scope ended in `access_denied`: "Policy evaluation failed for this request, please check the policy configurations." athenahealth refuses the whole request when any requested scope is not approved for the app. The preview app had 7 of the 16 scopes in `ATHENA_SCOPES` approved, without `patient/Patient.read`. Once all 16 were added under **Scopes → Edit Scopes** in the athenaConnect developer console, the next sign-in was granted.

**Verified import, December 15, 2026.** One sign-in at the shared preview server, choosing Jake Medlock's chart, saved 938 records with no refusals: 12 visits, 527 results, 169 documents, 67 orders, 43 conditions, 42 reports, 35 medications, 10 goals, 6 procedures, 5 devices, 4 allergies, 4 vaccines, 1 care plan and 1 care team. Every search was read from the shared server.

How a chart is filed: the practice number comes from the patient ID and must match `ah_practice`. The brand comes from `ah_brand`, and the chart-sharing group from the Patient's athenahealth extensions. The app looks the practice up in `health-systems.json.gz`. A practice with one listed address, or one address that fits the brand and group, uses that entry, so a Campbell Clinic chart lands under Campbell Clinic. Any other chart becomes a new health system, named from the Patient's managing organization. Its **Connect** button signs in at the shared server and accepts only that practice's chart. In test mode the chart goes to the test health system.

[Authorize endpoint](https://docs.athenahealth.com/api/guides/authorize-endpoint) · [Token endpoint](https://docs.athenahealth.com/api/guides/token-endpoint) · [Logout and other OAuth endpoints](https://docs.athenahealth.com/api/guides/additional-oauth-endpoints) · [FHIR base URLs](https://docs.athenahealth.com/api/guides/base-fhir-urls) · [Patient IDs](https://docs.athenahealth.com/api/fhir-r4/patient) · [Onboarding and the PHR test patient](https://docs.athenahealth.com/api/guides/onboarding-overview) · [Patient app scopes](https://docs.athenahealth.com/api/guides/authorization-overview)

### Which Epic APIs to register

On December 12, 2026, the sandbox registration was set to 340 APIs: every R4 **Read** and **Search** API that Epic lets a patient app use and that describes a person's health. Billing, insurer, staff, and facility APIs were left out. Read and Search are separate entries. Allow Epic time to load a change into the sandbox before testing it.

**Epic's error code says who was refused.** Live tests in the sandbox on December 12, 2026:

| What Epic answers | Meaning | What to do |
| --- | --- | --- |
| 4118, 59205, or 59220, "**user** not authorized" | Epic refused this record to this login, and does not say why. It can refuse one visit and send another of the same type. Reading by ID, searching by ID or visit number, and `_include` all give the same answer. | The registration is not the cause. Records lists it under **Refused by Epic**. |
| 59204, "**client** not authorized for …" | Epic is not serving that API to this app. It still answers 200 and leaves the results out. | Check that the API is registered. For **Outside Record**, see below. |
| 403 with no explanation | The same, for a whole record type | Add the API |
| 59168, "Transient processing issues" | Epic's server failed. Throughline asks three times. | Import again later |

Throughline keeps these answers on the source, as `refusals` and `notices`.

The same import as all three sandbox patients with a MyChart login gave the same refusals: family history for each one, and one "Office Visit" each (contact numbers 27556, 27558, and 27559) that holds most of that patient's records from dozens of different days. That points to how the sandbox is set up, not to one patient or to Throughline. A real hospital has not been tested.

The **Outside Record** APIs answered 59204 even though all 70 are registered. They return data that health insurers on Epic receive from other organizations, not more of a hospital's own chart. Epic's docs set them up under a separate **CMS Patient Access API** use case. Epic does not say whether choosing it is what turns them on.

**A production registration needs a shorter list.** Epic sends a patient app to hospitals automatically only when every API is on its USCDI list. One other API means each hospital must add the app by hand. On the production app, choose **USCDI v3** under **Automatic Client Distribution**, and Epic's picker shows only the APIs that qualify. Reason for Visit, Medical History, Family History, Appointments, Radiology Results files, and scanned Document Information do not qualify. [Epic's rules and full list](https://fhir.epic.com/Documentation?docId=patientfacingfhirapps)

The app follows that rule by itself. With `SMART_ENV=production` it leaves out the searches in `beyondStandard` in `server/adapters/smart.mjs`: family history, questionnaires, appointments, medical history, reason for visit, infections, genetics, daily activities, OB/GYN history, outpatient care plans, and the radiology, scanned and letter files. The sandbox still asks for them. Checked against Epic's list on December 13, 2026.

The import asks for the searches listed in `epicSearches` in `server/adapters/smart.mjs` and the record types in `rtypes` and `chartTypes` in `server/records/model.mjs`. It then reads the visits, orders, and results those records point to. Written lab reports are a separate search, `type=11502-2`. [Epic's lab document API](https://fhir.epic.com/Specifications?api=10133)

For imaging orders and referrals, register the available R4 ServiceRequest read and search APIs. Set `EPIC_SCOPES` or `ATHENA_SCOPES` to the registered patient read scopes, including `patient/ServiceRequest.read`. The adapter searches patient orders and reads missing request IDs cited by returned records. **Import details** shows coverage and failures. The order and referral path has been exercised with fictional FHIR responses from both vendors. [Epic order search](https://fhir.epic.com/Specifications?api=1054) · [Epic referral read](https://fhir.epic.com/Specifications?api=10164) · [athenahealth ServiceRequest](https://docs.athenahealth.com/api/fhir-r4/service-request)

## Authorize a source

Register throughline as a patient-facing standalone public client with authorization code and S256 PKCE. For Epic, obtain the appropriate nonproduction or production client ID and register the requested patient read APIs. For athenahealth, use a three-legged patient PHR app using Certified APIs. Register the exact callback shown when you choose **Connect** under **Records**. The default is `http://localhost:5173/oauth/callback`. For a registered HTTPS loopback callback, set `ASTER_TLS_CERT` and `ASTER_TLS_KEY` to a trusted localhost certificate and its private key, then open the HTTPS workspace. [Epic patient-app registration](https://fhir.epic.com/Documentation?docId=patientfacingfhirapps) · [athenahealth onboarding](https://docs.athenahealth.com/api/guides/onboarding-overview) · [athenahealth patient authorization](https://docs.athenahealth.com/api/guides/authorize-endpoint)

```powershell
$env:SMART_ENV = "sandbox"
$env:ASTER_PROFILE = "personal"
$env:EPIC_CLIENT_ID = "<Epic nonproduction client ID>"
$env:ATHENA_CLIENT_ID = "<athenahealth preview client ID>"
npm.cmd start
```

In sandbox mode, **Records** lists each vendor's test system. Real hospitals can be added there but not connected, because a sandbox client ID is not valid at them. Connect to the vendor using a sandbox patient. The service requests the patient context and read access to Patient, Encounter, Observation, Condition, MedicationRequest, DiagnosticReport, DocumentReference, and Binary. Epic is also asked for orders, study images, allergies, vaccines, procedures, pharmacy fills, care plans, goals, care teams, devices, family history, questionnaires, and appointments. athenahealth also requests OpenID, verifies the signed ID token, and checks its nonce. Override a registration’s read scopes with `EPIC_SCOPES` or `ATHENA_SCOPES`. Reconnect to refresh. Access tokens stay in memory during the import.

The patient preview displays identity details and the number of records retrieved. Confirm the patient before saving. Reimports use the issuer, resource type, and resource ID to update the same record. Coverage is reported for each search, including partial results. Imported encounter references create graph connections. Use the actual assessment and **Link a record** to add a clinician’s hypothesis to a problem.

### Add a hospital or clinic

In production mode, a new personal workspace starts empty. Choose **Records → Add Data → Health System**, then **Epic MyChart** or **athenahealth**. Epic MyChart asks you to find your hospital by name or city, and **Connect** goes straight to its MyChart sign-in. athenahealth signs in once and lists every practice that holds your chart. One client ID per vendor is meant to cover every hospital on that vendor, so nothing is configured per hospital. A hospital can still refuse the app until the vendor has sent it the registration. Each hospital needs its own portal sign-in, and refreshing needs another. athenahealth practices can share one: see [One athenahealth sign-in for every practice](#one-athenahealth-sign-in-for-every-practice).

The search runs on this computer against `health-systems.json.gz`. It holds the lists that [Epic](https://open.epic.com/Endpoints/Brands) and [athenahealth](https://service-base-urls.api.fhir.athena.io/athena-fhir-service-base-urls.json) publish: 24,872 health systems and practices on December 13, 2026. Organizations that share one sign-in address count as one connection. Places on other records systems are not in the list.

The running app keeps the list up to date by itself. When its copy is more than a week old, it downloads both lists again (about 230 MB) in the background and keeps the result in the data folder. The app keeps answering while it does. If a download fails or a list looks cut short, the current list stays in use and the app tries again the next day. Only the whole lists are downloaded, so nobody learns which hospital you search for. Set `DIRECTORY_REFRESH=off` to keep the shipped list.

This rebuilds the list that ships with the app:

```powershell
npm.cmd run directory
```

To avoid typing these each time, put them in a `.env` file in this folder, one `NAME=value` per line. Git ignores the file. Values set in the terminal win, and a copy started with `ASTER_DATA` ignores the file.

For production, set `SMART_ENV=production` and use the registered production IDs. Sandbox and production have separate default data directories. A sandbox pass requires an actual patient grant, a scoped Patient read, and successful clinical reads. Compare documents and dated results against the test chart. The vendor sandboxes may return different synthetic people, so use separate sandbox data directories for unrelated test patients.

## Add a paper record

Choose **Records**, **Add Data**, **Import Data**, then **Paper Record**, and pick a PDF or a photo. The form fills in the date, clinician and place from labels on the page, such as “Date of Service” or “Facility”. Each one shows the line it came from. Check them, change what is wrong, then add the record.

Fixed rules in `server/records/paper-details.mjs` choose the details. A detail with no label stays blank. Two different answers become a choice. The first 20 pages are read.

Photos and scanned pages are read with [Tesseract](https://github.com/tesseract-ocr/tesseract), a free program that turns a picture into words. It comes with the app and runs on this computer, so the picture is sent nowhere. It can misread, so a word it was not sure of is offered for you to confirm and is not filled in. Up to 8 scanned pages are read in one file. It is made for print, so do not rely on it for handwriting.

Every word on the page is saved with the record and shown under **Full text** when you open it. The Timeline search and connected agents can find it too. A report quotes the lines of it that are about its problem. In text read from a picture, `[?]` marks a word that was hard to read and `[unclear]` one that could not be read. Some mistakes have no mark, so check anything important on the page itself. A record added before its words were kept is read the first time you open it.

## Add original scans

Portals share the report and rarely the pictures. Hospitals hand over the original DICOM files on a disc, in a folder, or in a ZIP. In the personal workspace, choose **Records → Add Data → Import Data → Scans** and give it the whole thing. The viewer programs and other extras on a disc are ignored.

Check the list before saving. Each scan shows its name, date, hospital and the patient name in the file. A scan with a different birth date starts unchecked. A scan joins its report when the scan number or order number matches. Otherwise a report of the same type on the same day is suggested, and the patient decides. Reports that arrive later join only when a number matches.

The originals are kept unchanged in the encrypted records file, with everything else. Adding a second disc for the same scan adds the images that were missing. There is no button to remove a scan yet.

**View images** opens [OHIF](https://ohif.org), an open source viewer under the MIT license. `npm.cmd run viewer` fetches it once (48 MB) and checks it against a fixed fingerprint. It runs at its own local address, port 5175 by default (`VIEWER_PORT`), and the browser blocks it from contacting any other address, including the rest of throughline. OHIF states that it is for investigational use, so it does not replace a radiologist's reading.

`server/adapters/viewer-controls.js` adds throughline's own controls on top of OHIF. Drag moves the picture, a pinch (or Ctrl and the mouse wheel) zooms where the pointer is, and two fingers (or the mouse wheel) change the slice. The buttons at the bottom pick the plane: **As scanned**, **Front**, **Side**, **Top** or **All three**, where dragging a line moves that slice. **Fit** shows the whole picture again. One click on the left opens a set of pictures. The **body map** in the corner shows where the current slice sits on the widest pictures in the scan, usually the quick positioning ones, and clicking or dragging on it moves the slice. The coloured arrows point to the patient's left (red), back (green) and head (blue), and slices use the same colours. X-rays have no position in the body, so they show neither. Only scans made of evenly spaced slices can be turned into other planes, and those views are softer than the original one.

Each set of pictures says what it is for, such as "For seeing anatomy". `server/records/scan-purpose.mjs` works this out with fixed rules on the settings the scanner wrote into the file, then on the name. No AI is involved, and the same file always gives the same line. If the name and the settings disagree, or the file says too little, the purpose is left out. Point at a picture to see what the line is based on.

[dcmjs](https://github.com/dcmjs-org/dcmjs) reads the DICOM files and [yauzl](https://github.com/thejoshwolfe/yauzl) opens the ZIPs. Both use the MIT license.

## Get everything in one run

Add your hospitals, then choose **Records → Refresh data**. Refresh one health system, or choose **All**. throughline opens each portal's sign-in page in turn. After you sign in, it imports what that portal shares and opens the next one. A bar at the top shows progress. Point at its circle and click the X to cancel. If you leave a sign-in unfinished, choose **Refresh data** to start it again. Records are saved after each portal, so cancelling keeps what you have. Restarting the server ends the run.

You check the patient name at the first portal. After that, an import is saved without asking only when the portal's birth date and first name match the workspace, or when the hospital was already connected to the same patient. A different birth date is refused. Any other difference, such as a nickname, stops to ask.

The last screen lists what each hospital shared, which scans have a report but no pictures, and which hospitals failed. **Write the requests** opens the letters below with those hospitals chosen. You still read, sign and send each one.

A hospital appears in the run only after its vendor's client ID is set. See the connection setup above. No sign-in happens without you, and throughline never sees your portal passwords.

## Get problem suggestions

Throughline can suggest which health problem a visit was about. Suggestions are outlined tags on the visit, three at most. Press the name to tag the visit, or its × to turn it down for good. Nothing is tagged until you press it. When Jeff is sure of nothing, the hospital's own diagnosis is the suggestion. With neither, the visit shows **Tag a Problem**, a list of your problems that you can search or add to.

The suggestions come from [Jeff](https://huggingface.co/mstrasser/jeff-base), a small model that runs on your computer. Your records are not sent anywhere. Without Jeff, the only suggestions are the hospital's own diagnoses.

1. Install Python 3.13 or newer, then the `jeff-runtime` package.
2. Download the model `mstrasser/jeff-base` (about 1.7 GB) into the usual Hugging Face folder. The app never downloads it for you.
3. Put the Python that has it in `.env`, then restart the app:

```
JEFF_COMMAND="C:\path\to\venv\Scripts\python.exe"
```

If the graphics card works only inside WSL, use that Python instead:

```
JEFF_COMMAND=wsl -e env HF_HOME=/home/you/hf /home/you/venv/bin/python
```

Jeff runs only when records come in: from a portal, a refresh, a paper record, a scan or a visit you add. It reads the new records, and any older visit with no problem on it and no suggestion waiting for your answer. It works in the background, newest visits first, and picks up where it left off if you close the app partway. After you first turn it on, press **Refresh Data** once to have your existing visits read. A passage of about 700 characters takes under a second on a laptop graphics card and about 15 to 25 seconds without one. Its answers are kept in your records file, each workspace apart, under the model, version and question that gave them, and without the words it read, so each passage is read once. A new version of Jeff reads your visits again at the next import or **Refresh Data**. A passage it could not read, or that took over five minutes, is tried again at a later import, three times at most.

It is wrong sometimes. On 224 labelled passages it found 162 of 207 links and made 19 wrong ones, counting only 12 common problems.

## Request records from hospitals

Use this for anything a portal does not share, such as original scans and old charts. In the personal workspace, choose **Records → Add Data → Request Records by Letter**. Pick the hospitals, add any others by name, fill in your details once and sign. throughline writes one PDF letter per hospital. Nothing is sent until you send it.

Each letter asks for copies under the HIPAA right of access ([45 CFR 164.524](https://www.law.cornell.edu/cfr/text/45/164.524)). It can list the scans that have a report here but no pictures.

When you write a letter, throughline finds the records office and fills in its email address, fax number and online form, each with a link to the page it came from. You choose the method and whether to send. No AI is involved: the same page always gives the same answer.

1. `records-offices.json.gz` lists the records offices of Epic health systems, read from their own websites. throughline reads the source page again before you send. If the address has changed, it searches the website afresh.
2. Any other hospital is looked up on the spot. `hospital-websites.json.gz` gives its website, from the federal hospital list, the federal health center list and Wikidata. The website must show the hospital's name, and its state or city when throughline knows it. Then `finder.mjs` follows links about medical records and copies the addresses it finds there.
3. If there is no known website, you can enter it.

Some websites refuse to be read by apps, and some only have a form to print. throughline says so and links to the page. The hospital's website sees a normal visit from your computer, with nothing about you. Set `RECORDS_LOOKUP=off` to turn lookups off. `node server/adapters/hospitals/websites.mjs` and `node server/adapters/hospitals/offices.mjs` rebuild the two lists.

**Send** offers these ways:

- **Email.** The app downloads an email with the letter attached. Open it in your email app and send it. To send straight from throughline, set the variables below.
- **Fax.** **Send fax** passes the letter to [GotFreeFax](https://www.gotfreefax.com/mcp-server), a free service made for apps. It needs no account. It emails you a link, and the fax goes out only after you click it, within five days. throughline checks for delivery while the Records page is open, then starts the deadline. The limits are the US and Canada, 3 pages a fax, and 2 faxes a day.
- **Online form, mail or in person.** Use the PDF, then choose **Mark as sent**.

Letters that carry the sandbox test patient's name cannot be sent by email or fax.

GotFreeFax receives your name, your email address, the fax number and the letter, which includes your birth date and address. Its [privacy policy](https://www.gotfreefax.com/privacy.aspx) says it deletes documents after 5 days and shares faxes only with its carriers. It does not mention HIPAA. Nothing goes there until you press **Send fax**. An agent cannot use it through throughline.

To send email from throughline, set these before `npm start`. Use an app password, not your normal password. It is read from the environment and never saved.

| Variable | Value |
| --- | --- |
| `MAIL_USER` | Your email address. Gmail, iCloud, Yahoo, Fastmail and AOL are recognized. |
| `MAIL_PASSWORD` | An app password from that account |
| `MAIL_HOST`, `MAIL_PORT` | Only for other providers |

Another agent can also look up addresses and prepare requests. See [Connect an agent](#connect-an-agent).

The Records page counts down to the deadline: 30 days after sending, plus five for paper mail, plus 30 if the hospital writes to ask for its one extension. From July 19, 2027 the first deadline is 15 days ([91 FR 74848](https://www.federalregister.gov/documents/2026/11/19/2026-23429/hipaa-privacy-rule-changes-to-support-coordinated-care-and-individual-engagement-and-reduce)). The real clock starts when the hospital receives the request. Some states set shorter deadlines, which throughline does not track. Overdue and incomplete requests each have a follow-up letter that carries the original.

Letters are kept in the encrypted records file, with the records. [PDFKit](https://pdfkit.org) (MIT) writes them, [DejaVu](https://dejavu-fonts.github.io) supplies the fonts, and [Nodemailer](https://nodemailer.com) (MIT-0) sends the email.

## Connect an agent

Launch `node mcp.mjs` as a local **stdio** MCP server. It supports the MCP 2025-11-25 initialization handshake. The browser app can be closed while an MCP client reads saved records. The sample client configuration below opens fixture data.

```json
{
  "mcpServers": {
    "throughline": {
      "command": "node",
      "args": ["C:/path/to/throughline/mcp.mjs"],
      "env": { "ASTER_PROFILE": "demo" }
    }
  }
}
```

| Tool | Result |
| --- | --- |
| `list_sources` | Source sites, fixture or authorized status, last sync, search coverage |
| `search_records` | Paginated matches with stable IDs |
| `get_history` | Dated evidence and typed connections for a selected ID |
| `get_record` | Original FHIR metadata, attribution, patient account, and attachment availability |
| `read_attachment` | Original saved document or scan |
| `list_record_requests` | Hospitals with no request yet, drafts waiting, and what was sent |
| `draft_record_request` | Saves a draft request and a suggested address. It sends nothing |

For Claude Code, this command connects your personal workspace. Claude can then read your saved records, so what it reads goes to Anthropic.

```powershell
claude mcp add throughline -e ASTER_PROFILE=personal -- node C:/path/to/throughline/mcp.mjs
```

Then ask, for example: “Draft records requests to all my hospitals. Find each records office on the hospital’s own website.”

Drafts appear under **Records → Records requests**, each with its address and a link to the page it came from. **Review** asks for your details and signature the first time, then shows the signed letter and the filled-in address. You press the final button. An email address on a different website than its page is marked, because hospitals do hire records companies but a wrong address would receive private details.

The connection has no tool that sends, and it cannot change your records. Drafts wait apart from your records until you act. This limits the connection only. An agent that also controls your browser or your computer could press buttons like any program you run.

For example, search for “dizziness,” call `get_history` with `id: "dizzy"`, and pass the investigated relationship’s evidence ID to `get_record`. Set `ASTER_PROFILE=personal` on a trusted client to grant that client read access to saved personal records. Use the same `SMART_ENV` and any custom `ASTER_DATA` directory as the web server. Drafts and private clinician feedback are excluded from MCP tools and shared briefs.

## Local storage and sharing

Everything is saved in one encrypted SQLite file, `throughline.db`, in the data folder (`.aster/local`, `.aster/sandbox` or `ASTER_DATA`): records, links, answers, requests, papers, scans and letters. Each record is kept whole, as it arrived. Run one copy of the app per data folder. Scans being imported wait unencrypted in `arriving` until you save or cancel them.

The file opens with a recovery key. The computer keeps the key for you: Windows ties it to your sign-in (`throughline.key`), a Mac keeps it in the Keychain, and Linux in its password store (`secret-tool`). On a computer with none of these, set `RECORDS_KEY` in `.env`. To see your key, or to enter it on another computer:

```powershell
npm.cmd run key
```

Write the key down. Without it and without this computer, nobody can open the records.

The app keeps its own backups in `backups` in the data folder: one a day while it runs (the newest 3), and one before anything changes the file's layout. Each is the whole file, locked with the same key, and checked after it is made. To list them, or to put one back after closing the app:

```powershell
npm.cmd run restore
```

```powershell
npm.cmd run restore 2026-12-21T03-33-33-360Z-daily.db
```

The records as they were before go into a backup of their own first. If `throughline.db` goes missing while there are backups, the app does not start empty: it names the newest backup and the command that puts it back. To move to a new computer, copy `throughline.db` (or a backup, renamed to `throughline.db`) into its data folder and run `npm.cmd run key` there.

The first start after this change moves the older JSON, scan and letter files in, compares every one, makes a locked backup, and then deletes the originals, which were not encrypted. Files the older version left half written are deleted, and its list of sign-ins too. If an older version saves files again after the move, they are never mixed into the records: the next start keeps them, encrypted, inside `throughline.db`, deletes the originals and says so once. Anything in those folders that the older version did not make stays where it was.

Both servers bind to loopback, and the owner workspace trusts whoever is signed in to the computer.

Share URLs are immutable snapshots of the selected material, valid for 1, 7, or 30 days. The separate reader checks the token hash, revocation, and expiry on every request. The default link opens on this computer. To support another device, route a patient-controlled HTTPS hostname to the **reader only**, by default port 5174, and set `SHARE_BASE_URL` to that origin before creating the link. The owner port stays private. No external hosting was provisioned. Copies already saved by a recipient are outside link revocation.

## Throughline Wrapped

Open http://localhost:5173/wrapped or select Wrapped at the bottom of the navigation. It answers one question first: how many appointments you had in a year. Under the count are the dates and a few facts. When the records say some appointments were in person and some by phone or video, a bar shows how many of each; appointments the records don't describe are never put in either. Then comes the year as a calendar, then every appointment it counted, by month. Press in person or phone or video to show only those, a day to find its appointments, and an appointment to open it in My Health. An appointment is a visit, or a therapy session, on a known day that took place. Canceled visits and those entered by mistake are left out. Care that ran for weeks with no date for each session is listed under Ongoing Care and not counted. Two systems describing the same visit count twice until one is marked a duplicate. The year before is compared over the same dates.

**Records → Add Data → Import Data → Past Visit** lets you add completed visits. If a health system search finds nothing, it offers to ask that place for your records by letter or to add a paper record. This package contains no saved workspace data. Live vendor authorization still requires registration and testing.

## Read your records in Obsidian

Set `RECORDS_VAULT` in `.env` to a folder of its own, then open that folder as a vault in Obsidian. Throughline fills it and keeps it up to date while the app runs. It holds readable copies of your health records, so choose a place you trust.

- `records/<specialty>/<date clinician @ place>/` holds each visit with its notes, reports and original files. Scans, results and notes without a visit sit in `records/imaging`, `records/test results` and `records/notes`.
- `conditions` and `medications` hold one file for each, with every health system that wrote it down.
- `clinicians` and `health systems` list the records from each. `lists` holds single measurements, allergies, vaccines, orders and the like as tables. `all records.base` is one sortable table of everything.
- Every record opens with the same properties: date, type, health system, clinician, specialty, linked records and source.

Write under **My Notes** in any file and your words stay when the record changes. Change anything above that heading and Throughline leaves the whole file to you. It follows files you move, and it does not bring back files you delete. Records from a vendor's test patient are never included. Scans link to their folder of pictures instead of copying it.
