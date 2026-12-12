# throughline

A local, single-patient health atlas for UW Health in Madison and Campbell Clinic Orthopaedics in Memphis. The browser and read-only MCP server use the same dated records, source identifiers, and relationships.

## Run

Use Node.js 22 or later. The workspace serves D3 locally.

```powershell
npm.cmd ci
npm.cmd start
```

Open [the private workspace](http://localhost:5173). Run `npm.cmd test` for the fixture integration suite. Set `PORT` and `SHARE_PORT` to change the two listener ports.

The initial workspace is synthetic. Select the profile at the bottom of the sidebar to switch between the sample and a separate personal workspace. The site names in the sample identify the integration targets. The clinicians, visits, results, and statements are invented.

The personal workspace starts with [Records](http://localhost:5173/?source=all). Health systems with dated visits appear newest first, based on the latest visit at each system. Each system's visits appear newest first by default. Confirming an import saves the returned FHIR resources and available document attachments in the active profile under `ASTER_DATA`. The view reads that local copy. Records with an encounter reference appear under that visit, even when the source withholds the visit details. A later result can also appear under the ordering visit when the result references an imported order. Records without a supported visit link stay available under **Unlinked records**.

## Try the case

1. The map opens with all problems in view. Click a problem to zoom smoothly to its visits and evidence. Scroll back out to restore the overview. The next time you open the map, zooming in uses your last selected problem when available. Use **My problems** above the map to filter the records. Drag a node to rearrange its neighborhood. Select **Dizziness on standing** and **Blood pressure changes** together to see their shared blood pressure result. Drag the **Timeline** dot to see evidence through a year. It stays there until you move it again. The right endpoint is **Present**. The care period selector limits dated evidence to the last one, two, or five years leading up to that endpoint. **Show resolved** includes previously resolved problems, such as the sample ankle pain.
   Switch to **Body systems** with dizziness selected and choose **Heart & circulation**. Hover or focus a line to read its relationship. Select the line, or choose **investigated** under **Connections**, to read the assessment. **All linked areas** includes problems whose body system is still unknown.
2. Open **Dizziness on standing → Prepare visit brief**. The chart records a 10 mg prescription. The patient reports taking 5 mg. The two assessments consider different explanations and leave the cause open.
3. Edit the brief and select **Share selection**. Choose sections, source excerpts, and an expiry. Open the link in a separate browser session. Revoke it under **Visit briefs**.
4. **Add entry** accepts a problem before a diagnosis or system is known. Save a note ahead of a visit and later use **Link a record**. **My journal** also supports reviewing, editing, discarding, and approving a consented synthetic transcript draft.
5. Under **Records → Sources**, import a PDF, JPEG, or PNG and optionally transcribe a source excerpt. The original scan is retained.

The area selector groups patient-friendly body systems separately from specialties that span the body, such as oncology and psychiatry. Areas appear on a problem’s graph when its records have a link to them. The navigation vocabulary draws on [MedlinePlus Health Topics](https://medlineplus.gov/healthtopics.html) and the [ABIM Internal Medicine blueprint](https://www.abim.org/Media/h5whkrfe/internal-medicine.pdf).

## Connection evidence

Public SMART discovery returned authorization and token endpoints with S256 PKCE at all four endpoints below. The local test suite covers both vendors with mocks. On December 11, 2026, an authenticated Epic sandbox import saved 299 unique records for a synthetic patient. That import used the narrower authorization request `launch/patient patient/Patient.read` after the initial request failed. The default request later reached sign-in, but the reconnect ended before a second import. The athenahealth authenticated preview read and both production reads remain unverified.

| Target | SMART discovery | Clinical data used in this build |
| --- | --- | --- |
| UW Health, Madison | [Production metadata](https://epicproxy.hosp.wisc.edu/FhirProxy/api/FHIR/R4/.well-known/smart-configuration) and [Epic sandbox metadata](https://fhir.epic.com/interconnect-fhir-oauth/api/FHIR/R4/.well-known/smart-configuration) responded | Epic sandbox import included 5 visits and 5 clinical notes. The medication search returned HTTP 400. |
| Campbell Clinic Orthopaedics, Memphis | [Production metadata](https://api.platform.athenahealth.com/1366/brand/1/csg/21/fhir/r4/.well-known/smart-configuration) and [athenahealth preview metadata](https://api.preview.platform.athenahealth.com/fhir/r4/.well-known/smart-configuration) responded | Synthetic athenahealth-shaped FHIR and assessment text |

The Epic directory lists UW Health under organization 827. The federal Lantern organization feed lists Campbell Clinic East Memphis, Germantown, and Collierville at athena practice 1366, brand 1, chart-sharing group 21. The connector uses this site-specific audience and checks the returned production patient context before reading clinical data. [Epic endpoint directory](https://open.epic.com/MyApps/endpoints) · [Lantern organization directory](https://lantern.healthit.gov/?tab=downloads_tab) · [Campbell Clinic patient portal](https://www.campbellclinic.com/about-campbell-clinic/patient-portal/) · [athenahealth patient IDs](https://docs.athenahealth.com/api/fhir-r4/patient)

In Epic's API picker, select **MedicationRequest.Search (Signed Medication Order) (R4)** for chart orders. The sandbox registration used **Order Template Medication**, which searches by `_id`. Throughline searches by patient. [Epic's order template API](https://fhir.epic.com/Specifications?api=10096)

For visit reasons, select **Condition.Search (Reason for Visit) (R4)**. For the written files attached to imaging reports, select **Binary.Read (Radiology Results) (R4)**. These are narratives and impressions. The scan images need a separate connection. [Epic visit reasons](https://fhir.epic.com/Specifications?api=10208) · [Epic radiology files](https://fhir.epic.com/Specifications?api=10230)

For imaging orders and referrals, register the available R4 ServiceRequest read and search APIs. Set `EPIC_SCOPES` or `ATHENA_SCOPES` to the registered patient read scopes, including `patient/ServiceRequest.read`. The adapter searches patient orders and reads missing request IDs cited by returned records. **Import details** shows coverage and failures. The order and referral path has been exercised with fictional FHIR responses from both vendors. [Epic order search](https://fhir.epic.com/Specifications?api=1054) · [Epic referral read](https://fhir.epic.com/Specifications?api=10164) · [athenahealth ServiceRequest](https://docs.athenahealth.com/api/fhir-r4/service-request)

## Authorize a source

Register throughline as a patient-facing standalone public client with authorization code and S256 PKCE. For Epic, obtain the appropriate nonproduction or production client ID and register the requested patient read APIs. For athenahealth, use a three-legged patient PHR app using Certified APIs. Register the exact callback shown in the connection setup under **Records → Sources**. The default is `http://localhost:5173/oauth/callback`. For a registered HTTPS loopback callback, set `ASTER_TLS_CERT` and `ASTER_TLS_KEY` to a trusted localhost certificate and its private key, then open the HTTPS workspace. [Epic patient-app registration](https://fhir.epic.com/Documentation?docId=patientfacingfhirapps) · [athenahealth onboarding](https://docs.athenahealth.com/api/guides/onboarding-overview) · [athenahealth patient authorization](https://docs.athenahealth.com/api/guides/authorize-endpoint)

```powershell
$env:SMART_ENV = "sandbox"
$env:ASTER_PROFILE = "personal"
$env:EPIC_CLIENT_ID = "<Epic nonproduction client ID>"
$env:ATHENA_CLIENT_ID = "<athenahealth preview client ID>"
npm.cmd start
```

Open **Records → Sources** and connect to the vendor using a sandbox patient. The service requests the patient context and read access to Patient, Encounter, Observation, Condition, MedicationRequest, DiagnosticReport, DocumentReference, and Binary. athenahealth also requests OpenID, verifies the signed ID token, and checks its nonce. Override a registration’s read scopes with `EPIC_SCOPES` or `ATHENA_SCOPES`. Reconnect to refresh. Access tokens stay in memory during the import.

The patient preview displays identity details and the number of records retrieved. Confirm the patient before saving. Reimports use the issuer, resource type, and resource ID to update the same record. Coverage is reported for each search, including partial results. Imported encounter references create graph connections. Use the actual assessment and **Link a record** to add a clinician’s hypothesis to a problem.

For production, set `SMART_ENV=production` and use the registered production IDs. Sandbox and production have separate default data directories. A sandbox pass requires an actual patient grant, a scoped Patient read, and successful clinical reads. Compare documents and dated results against the test chart. The vendor sandboxes may return different synthetic people, so use separate sandbox data directories for unrelated test patients.

## Read-only patient-record MCP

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

For example, search for “dizziness,” call `get_history` with `id: "dizzy"`, and pass the investigated relationship’s evidence ID to `get_record`. Set `ASTER_PROFILE=personal` on a trusted client to grant that client read access to saved personal records. Use the same `SMART_ENV` and any custom `ASTER_DATA` directory as the web server. Drafts and private clinician feedback are excluded from MCP tools and shared briefs.

## Local storage and sharing

Both servers bind to loopback. The owner workspace trusts the local OS user. JSON and document files under `.aster` rely on account and disk protection. Set `ASTER_DATA` to an account-private directory on encrypted storage for real records. Run one writer per data directory.

Share URLs are immutable snapshots of the selected material, valid for 1, 7, or 30 days. The separate reader checks the token hash, revocation, and expiry on every request. The default link opens on this computer. To support another device, route a patient-controlled HTTPS hostname to the **reader only**, by default port 5174, and set `SHARE_BASE_URL` to that origin before creating the link. The owner port stays private. No external hosting was provisioned. Copies already saved by a recipient are outside link revocation.

## Throughline Wrapped

Run node server.mjs with Node 22+ and open http://localhost:5173/?wrapped or select Wrapped in the navigation. The sample workspace has a 2025 recovery note and a separate fictional 14-card example in the year selector. Personal recaps only use your saved records. A completed encounter is a finished FHIR Encounter or a visit you confirmed. Different source IDs remain separate, even if two systems describe the same visit. Service labels may differ from specialties. Clinicians are grouped by their displayed names. Gaps describe the available records only. Screenings and vaccines are illustrated in the example only.

**Records → Sources** lets you add completed visits and save integration requests for either a practice or EHR. Requests are stored in the current local profile and never submitted to a central service. This package contains no saved workspace data. Live vendor authorization still requires registration and testing.
