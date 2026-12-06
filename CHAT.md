# Throughline · conversation archive

December 3–6, 2026 · User messages and assistant replies in chronological order. Attachments are named only. Local file paths, progress updates, and tool activity are omitted. Earlier proposals and research reflect the conversation at the time. See the [current specification](./README.md).

## 1 · User · 2026-12-03

*Attachment · codex-clipboard-c53f9f13-ccac-433d-b854-22c0231f558f.png*

i wanna build this but a more optimistic one i think via epic is probably easiest

## 2 · User · 2026-12-03

i want to connect w fhir

## 3 · User · 2026-12-03

it should coutn each completed encoutner

## 4 · User · 2026-12-03

i want web baesd

## 5 · User · 2026-12-03

no let me just log into my epic accoutn and it has minimal read and then can give me a wrapperd

## 6 · Assistant · 2026-12-03

which hospital or health system runs your mychart? i need its name or public login url to look up the right fhir connection. no login details.

## 7 · User · 2026-12-03

uw madison

## 8 · User · 2026-12-03

but also i want it separated by specialty

## 9 · User · 2026-12-03

like let's start w connecting my epic accoutn -- what do u need to stablish the fhir connection or is that even the best way to access my data

## 10 · Assistant · 2026-12-03

*yes, SMART on FHIR is the right approach. your mychart login is sufficient once the app is registered with epic.*

i verified [uw health’s fhir endpoint](https://epicproxy.hosp.wisc.edu/FhirProxy/api/FHIR/R4/.well-known/smart-configuration) supports browser-based authorization.

**what we need rn**

- a free [epic developer account](https://fhir.epic.com/)
- a registered patient-facing app with a production client id
- read-only encounter search access

then the experience is **sign in with mychart → authorize access → see your wrapped.** no passwords shared with us, no file uploads.

the remaining uncertainty is whether uw health consistently populates specialty within encounter records.

[the web prototype is published privately](https://year-in-bloom-care-mg26.lukasrhoades11.chatgpt.site). live patient access is pending registration.

[epic’s registration requirements](https://fhir.epic.com/Documentation?docId=cms_access_playbook)

## 11 · User · 2026-12-03

i just contacted epic dev accoutn. how do i do the other stuff?

## 12 · Assistant · 2026-12-03

*register bloom once, then anyone using a supported mychart organization can potentially connect.*

##### 1. [my apps → create an app](https://fhir.epic.com/Developer/Apps)

| field | value |
|---|---|
| app name | Bloom |
| application audience | patients |
| application type | web, standalone |
| FHIR version | R4 |
| OAuth 2.0 | yes |
| confidential client | no |
| refresh tokens | no |
| enable auto-download | yes, USCDI v3 |
| APIs | `Encounter.Search (Patient Chart) (R4)` |

**redirect URI** — copy exactly, including the trailing slash.

```text
https://year-in-bloom-care-mg26.lukasrhoades11.chatgpt.site/
```

**app description**

> Bloom generates a personalized annual healthcare recap from completed encounters, including visit frequency and specialty breakdowns. Data is processed locally in the browser without persistent storage.

##### 2. save and mark ready for sandbox

send me the **non-production client ID**. i'll wire it up and test with synthetic patients.

##### 3. production

after testing, mark ready for production and give me the production client ID. once uw health receives the registration, we can test your actual mychart login.

**don't mark ready for production yet.** epic freezes most technical settings upon activation.

[epic registration documentation](https://fhir.epic.com/Documentation?docId=cms_access_playbook) · [encounter API](https://fhir.epic.com/Specifications?api=909)

## 13 · User · 2026-12-03

is it not possibel to make it generic to epic instances

## 14 · Assistant · 2026-12-03

*yes. one app, one production client ID, many epic instances.*

epic maintains a [machine-readable directory of healthcare organizations](https://open.epic.com/MyApps/endpoints) and their FHIR endpoints.

the flow becomes:

1. search for your hospital.
2. log in through its mychart.
3. authorize read-only access.
4. get your wrapped.

eligible hospitals automatically receive your app registration unless they've disabled auto-download. [epic documentation](https://fhir.epic.com/Documentation?docId=cms_access_playbook)

**nothing changes in your registration instructions.** the organization picker and dynamic endpoint discovery are changes on my end.

## 15 · User · 2026-12-03

and if ive connectedm y accoutn via care everywhere in mychart, does it show up if i log in thru my hospital?

## 16 · Assistant · 2026-12-03

*not reliably. what you see in mychart can exceed what a third-party app receives through FHIR.*

- **mychart** aggregates information from linked organizations.
- **FHIR** authorizes access through an individual organization's endpoint. outside encounters may be included if incorporated into its records.

i couldn't verify whether uw health exposes linked encounters through `Encounter.Search`.

for a comprehensive wrapped, we'd support connecting multiple hospitals and deduplicating encounters across them.

[uw health account linking](https://mychart.uwhealth.org/MyChart/community/faq) · [epic third-party data sharing](https://www.mychart.org/l/en-us/help/share-health-data-app/)

## 17 · User · 2026-12-03

ok im waiting on open @ epic to repsond to me but what info do we put in the wrapped short bullets pls

## 18 · Assistant · 2026-12-03

*celebrate the effort of taking care of yourself.*

- total completed encounters
- visits by specialty
- number of distinct clinicians seen
- most-visited specialist
- busiest month
- favorite appointment weekday
- virtual vs. in-person visits
- longest stretch without an appointment
- new specialties explored
- preventive screenings completed
- vaccines received
- health milestones, where clinically meaningful
- year-over-year changes
- a personalized closing card celebrating your persistence

*screenings, vaccines, and clinical milestones would require additional FHIR permissions.*

## 19 · User · 2026-12-03

show me

## 20 · Assistant · 2026-12-03

*your 2026, wrapped.*

🌻 **you showed up for yourself 149 times.**
that's nearly three times a week.

🫶 **you had 37 people in your corner.**
across 13 medical specialties.

🎧 **your top genres**
- physical therapy — 42 visits
- primary care — 31
- neurology — 24
- cardiology — 18
- dermatology — 12
- everything else — 22

📅 **march was your busiest month.**
23 appointments. an impressive feat of calendar management.

💻 **you took 38 appointments from home.**
pants optional.

🏆 **your most consistent relationship**
dr. chen. 19 visits. more than most friendships survive.

🌱 **you invested in future you.**
4 preventive screenings. 3 vaccinations.

☀️ **your longest appointment-free streak**
27 glorious days.

💌 **149 appointments. 365 days.**
and a whole life lived in between.

*illustrative data.*

## 21 · User · 2026-12-03

no lik eshow me in the app

## 22 · User · 2026-12-03

i want it to be scrollable like spotify wrapped

## 23 · Assistant · 2026-12-03

*[open bloom wrapped](https://year-in-bloom-care-mg26.lukasrhoades11.chatgpt.site)*

nine animated, full-screen cards. scroll vertically or swipe through. fictional data until epic access is ready.

## 24 · User · 2026-12-03

those don't cover all the things you said??

## 25 · Assistant · 2026-12-03

*[updated bloom — all 14 cards](https://year-in-bloom-care-mg26.lukasrhoades11.chatgpt.site/?wrapped=full)*

added the missing weekday, new specialties, health milestones, year-over-year comparison, and all 13 individual specialty counts.

still using fictional data.

## 26 · User · 2026-12-03

how can i generalize this? i saw a a few other people for PT at my gym and my osteopath thru her dpc practice and also vision therapist

## 27 · User · 2026-12-03

they're not on epic

## 28 · Assistant · 2026-12-03

*make the unit of abstraction a completed care encounter. epic is just one data source.*

| source | captures |
|---|---|
| FHIR | epic and other compatible EHRs |
| insurance claims | covered visits across providers |
| google/apple calendar | gym PT, vision therapy, private practices |
| email receipts | cash-pay visits, DPC, independent providers |
| manual entry | everything else |

**the killer feature might be calendar integration.** automatically identify likely healthcare appointments, group recurring visits, then let users confirm attendance in bulk.

> we found 24 appointments with sarah at your gym.
> physical therapy?
> **confirm all · edit · exclude**

deduplicate across sources, preserve distinct same-day encounters, and never assume scheduled means completed.

this expands bloom from a mychart wrapped into a **wrapped for everything you did to take care of yourself.**

## 29 · User · 2026-12-03

I think the patient should get complete  and they know certain aspects I think their integration with all the details and there's  I think we can really keep making a better decisions

## 30 · Assistant · 2026-12-03

*the patient is the only person present across every care setting.*

bloom could give them a longitudinal view of their own care, with the ability to fill in what medical records miss.

- **what happened** — visits, treatments, tests, costs.
- **how it felt** — symptoms, energy, pain, quality of life.
- **what changed** — progress toward personally meaningful goals.
- **what seemed to help** — patterns over time, with uncertainty preserved.

wrapped is the annual reflection. the underlying product is a patient-owned history that helps them make better decisions throughout the year.

## 31 · User · 2026-12-03

*Attachment · throughline-prototype-2026-12-03.zip*

this is oemthign else ive been working on. i want it to be a longitudinal view of all their care and i think the wrapped coudl be a feature but i think this wrapped is an easire thing to launch as a flashy thing

## 32 · Assistant · 2026-12-03

*wrapped is the acquisition strategy. throughline is the retention strategy.*

the clever part is that generating someone's wrapped requires them to do the hardest part of adopting throughline — connecting their fragmented medical history.

- **december:** “what did my year in healthcare look like?”
- **january:** “what actually helped me feel better?”
- **before every appointment:** “what's changed since i last saw this doctor?”
- **over years:** “what patterns have i missed?”

i'd launch **throughline wrapped** under the same brand, with the same underlying data model.

the biggest assumption worth testing is whether people will connect sensitive medical records for a few minutes of entertainment.

*the attached zip wasn't accessible, so i haven't reviewed your prototype yet.*

## 33 · User · 2026-12-03

unwrap it and look at it

## 34 · Assistant · 2026-12-03

*throughline already has something wrapped desperately needs — a way to tell stories about recovery, not just count appointments.*

i unpacked and inspected your prototype. the most interesting example is already in your synthetic data:

- **dec 2023** — ankle pain after a fall.
- **jan 2024** — orthopedic follow-up.
- **jan 2025** — “my ankle feels back to normal.”

that's a wrapped card. **a chapter you closed this year.**

throughline already supports:

- epic and athenahealth integration code
- patient journals and scanned records
- relationships between problems, visits, medications and results
- resolved problems and longitudinal timelines
- source attribution and editable visit briefs

i'd build wrapped directly on throughline's existing data model. keep its own playful visual identity and lightweight onboarding.

**the strategic distinction:** spotify wrapped tells you what you consumed. throughline wrapped could tell you what changed in your life.

## 35 · User · 2026-12-03

yea let's merge pls

## 36 · User · 2026-12-04

continue. and we should have a button at the bottom that's like request integration maybe w an ehr i don't personally use and don't need to integrate wit hbut if more people use it i'd want to support it. let's brainstorm this app together

## 37 · Assistant · 2026-12-04

for people who don’t know their ehr, what should the request form ask for?
- practice or hospital name, ehr optional
- ehr name only
- either one

## 38 · User · 2026-12-04

either one

## 39 · Assistant · 2026-12-04

*the most interesting product opportunity is what happens when someone realizes their medical record is incomplete.*

[open throughline wrapped](http://localhost:5173/?wrapped) · download merged source (local file)

merged and tested. added manual visits, recovery stories, year selection, and **request an integration** accepting either a practice or ehr name. requests are local-only pending a shared backend.

for brainstorming, i keep coming back to three moments:

- **before a visit** — what does this doctor need to know?
- **after a visit** — what actually happened, and did it help?
- **once a year** — how far have i come?

the question that changes the entire product direction is whether you want throughline to become **the place patients understand their medical history, or the place they actively manage their care.**

those imply very different reasons to open the app tomorrow.

## 40 · User · 2026-12-04

Imagine you're a patient. Imagine like, look at my Mobs Health obsidian vault. It has like all of my, almost all of my health records. I have some stuff in Epic that I haven't downloaded. But I don't want to have to download it. So I want it to be kind of like actively updating unless it's not through Epic and maybe like my vision therapist is like on paper charts. So I would have to request those manually and scan those in. But like think about the patient experience and like at the end of the day, I just want an updated, complete medical record that I can trace through lines between all of my medical issues and build a story, a comprehensive story that is more holistic rather than segmented. What do you think is necessary from that? Like do a deep research into like patient experiences, look at Reddit, etc. And think about what features are necessary, what would solve that issue well. And the, tell me like what bottlenecks you have. I am still waiting on Athenahealth and Epic open FHIR integration. But like what else can we do in the meantime? And I also want like the year in review as like another feature that I can access from throughline

## 41 · User · 2026-12-04

I also want it to have like agentic capabilities of like, oh, I want to chat with an agent that is maybe more health focused. I know Google just released one that's like for clinicians. Can you see if I can access that? And how much it would cost and things like that? But I want to be able to like just talk to an agent about my health instead of reading through it myself, you know? Patient at the heart, patient first, user first, user obsessed like Steve Jobs. Look at what maybe other people have built and other problems they have talked about online and just like research. Take your time

## 42 · User · 2026-12-04

Something I'm also thinking about is whether, how should we host it? Because I want it to be really easy to integrate, but I also don't want the users have to upload their files and like it be on the web. Like I want it to be more local for security. But because I don't really want to have to deal with HIPAA. But can you help me think through and like research that? What would be like a good kind of deployment strategy for this? Because I want, I think it's just, I'm not trying to make money. I just think this is really helpful as someone who has seen many doctors across health systems. And it's just not centralized since I have, I don't know, I just think that was a big friction point for me. And I want to solve it for other people too

## 43 · Assistant · 2026-12-04

*i would centralize the patient's experience without centralizing custody of their medical records.*

throughline could be a free, local-first personal health application. patients install it, connect their providers, and own their medical history. you distribute the software. you never need to operate a central database of everyone's medical records.

after looking through your actual obsidian vault, researching patient experiences, and reviewing existing products, i think there's a considerably more interesting opportunity here than medical record aggregation.

### 1. what your vault taught me

i inspected `mobshealth` locally. none of its contents were uploaded to external research services.

| contents | count |
|---|---:|
| PDFs | 113 |
| PDF pages | 710 |
| PDFs with no extractable text | 70 |
| pages with no extractable text | 280 |
| markdown files outside hidden folders | 59 |
| obsidian link occurrences | 107 |
| standalone images and scans | 66 |

**62% of your PDFs are completely invisible to conventional text search.** this alone makes local OCR one of the highest-value features we could build today.

but the organization of your vault is more revealing than its size.

##### you're maintaining several distinct types of knowledge

- **clinical evidence** — imaging, examinations, prescriptions, reports.
- **lived experience** — symptoms, functional limitations, observations.
- **historical context** — injuries, prior abilities, circumstances surrounding onset.
- **hypotheses** — possible relationships between seemingly unrelated problems.
- **research** — papers, mechanisms, potential interventions.
- **decisions** — questions for doctors, things to investigate, treatments to try.

traditional EHRs capture primarily the first category. much of the information that makes your history intelligible lives in the other five.

##### a particularly revealing example

your headache history spans:

- handwritten headache logs from 2014–2018
- a later transcription of those logs
- a retrospective analysis of your pre-concussion baseline
- concussion appointments
- vision therapy notes
- a more recent headache log
- research into possible contributing mechanisms

your 52-page handwritten headache log has zero extractable text.

imagine asking throughline:

> what evidence do i have about how my headaches changed before and after my concussion?

it should be able to reconstruct the history, distinguish contemporaneous observations from retrospective interpretations, surface the original scanned pages, and identify periods where evidence is missing.

then:

> what else changed around the time i reported improvement?

your notes mention multiple simultaneous changes. the system should surface those competing explanations without prematurely attributing improvement to any single intervention.

**that's the product i would want as a patient.**

### 2. what other patients are experiencing

the problem is surprisingly well documented.

a nationally representative 2024 US survey found that **59% of individuals had multiple patient portals, yet only 7% used an app to consolidate their information.** [federal health IT data brief](https://healthit.gov/data/data-briefs/individuals-access-and-use-patient-portals-and-smartphone-health-apps-2024/)

a qualitative study of patients with multiple chronic conditions described managing medical information as substantial, largely invisible labor. patients relied on combinations of memory, paper, electronic tools and personal organizational systems. [research paper](https://www.jmir.org/2015/6/e137/)

i also went through patient discussions on reddit. these are qualitative signals, not representative prevalence estimates.

| recurring frustration | product implication |
|---|---|
| patients build enormous medical binders, but clinicians have little time to read them | automatically generate a concise, appointment-specific brief |
| patients forget what was discussed at appointments | capture decisions and outstanding questions immediately afterward |
| different portals contain different versions of their history | maintain source attribution and identify discrepancies |
| symptom tracking becomes another exhausting responsibility | passive collection and effortless conversational entry |
| patients repeatedly reconstruct their history for new specialists | reusable, continuously updated health narrative |
| patients struggle to connect symptoms across specialties | organize around problems and chronology alongside provider categories |

patient discussions worth reading:

- [medical binders — both their benefits and how they can backfire](https://www.reddit.com/r/ChronicIllness/comments/1rxvht9/please_keep_a_medical_binder/)
- [piecing together fragmented medical records](https://www.reddit.com/r/ChronicIllness/comments/1kfvwl0/)
- [what belongs on a one-page medical history](https://www.reddit.com/r/ChronicIllness/comments/1ent41g/)
- [remembering information from appointments](https://www.reddit.com/r/ChronicIllness/comments/1d35f1f/)
- [the burden of maintaining symptom tracking](https://www.reddit.com/r/cfs/comments/1wigre4/finding_a_way_to_log_everything_i_do/)
- [multiple mychart accounts with inconsistent information](https://www.reddit.com/r/healthcare/comments/1jmms2t/)

one particularly consequential finding from published research: among 22,889 surveyed patients who read their clinical notes, **21.1% perceived a mistake**, and 42.3% of those considered it serious. [JAMA Network Open](https://pubmed.ncbi.nlm.nih.gov/32515797/)

this makes patient corrections a first-class feature. the original record should remain intact alongside the patient's account.

### 3. what already exists

i would push back on the assumption that nobody has built this.

| product | what they've built |
|---|---|
| [Guava](https://guavahealth.com/article/getting-your-records-into-guava) | automatic portal sync, PDF parsing, symptom tracking, AI and appointment prep |
| [PicnicHealth](https://help.picnichealth.com/en/articles/2263808) | longitudinal records, AI search, supporting evidence, curated collections |
| [Fasten Health](https://github.com/fastenhealth/fasten-onprem) | open-source, self-hosted personal medical records. its current on-premises edition lacks direct EHR integration |
| [Apple Health](https://developer.apple.com/documentation/HealthKit/accessing-health-records) | periodically updated clinical records on-device from supported institutions |
| [Google Health](https://support.google.com/googlehealth/answer/16998660?hl=en) | provider connections, medical document uploads, conversational health assistant |

**guava is probably our closest competitor.** much of the original feature list is already available there.

the opportunity i see for throughline is the combination of:

- local ownership, including local AI
- patient-authored accounts alongside clinical accounts
- longitudinal relationships between medical problems
- explicit uncertainty and competing explanations
- preservation of the original evidence behind every conclusion
- an open, portable record that survives the company or developer disappearing

the last one matters particularly because you're doing this as a public good.

### 4. the patient experience i would build

imagine opening throughline for the first time.

##### onboarding

**bring your health history together**

- connect mychart
- connect athenahealth
- import an existing folder
- photograph paper records
- start with a conversation
- request another integration

no throughline account required.

no requirement to categorize 113 PDFs manually.

no requirement to remember the exact date of an injury that happened eight years ago.

##### the home screen

i'd simplify the current application around one primary interaction.

> **what would you like to understand about your health?**

underneath, a few contextual entry points:

- what changed since my last appointment?
- help me prepare for an upcoming visit.
- walk me through my history with this problem.
- what have i already tried?
- what's still unresolved?

then:

| navigation | purpose |
|---|---|
| **ask** | conversational access to everything |
| **my story** | continuously updated longitudinal narrative |
| **timeline** | every dated event and its supporting records |
| **health map** | explore relationships across problems |
| **visit briefs** | prepare for and summarize appointments |
| **records** | source documents, connections, missing information |
| **year in review** | wrapped |

i would retain your graph, but challenge its position as the default home screen. a graph asks someone to navigate their own complexity. a conversational interface lets them describe the question they came with.

##### the missing feature i care most about

**record completeness.**

the app should understand what it doesn't know.

an illustrative screen:

| source | coverage | status |
|---|---|---|
| uw health | 2022–present | synced today |
| campbell clinic | 2021–2025 | authorization expired |
| vision therapy | jan–may 2026 | paper records missing since june |
| gym PT | 14 confirmed visits | patient reported |
| DPC | 2025–present | records requested |

the app could maintain a lightweight request workflow for paper practices:

- generate a prefilled records request
- record when the patient sent it
- track outstanding requests
- accept a phone scan or PDF
- reconcile the returned documents with existing history

a patient should never have to maintain a separate spreadsheet to remember which records they're missing.

### 5. the AI agent

i think this is where throughline becomes genuinely useful on a recurring basis.

there's a distinction between asking a medically knowledgeable chatbot a question and asking an agent that has access to **your longitudinal evidence**.

i'd want five capabilities.

| capability | example |
|---|---|
| retrieve | “find every time someone evaluated my left hip.” |
| reconstruct | “what was happening in the six months before this started?” |
| compare | “how do the last three assessments differ?” |
| investigate | “which explanations have been considered, and what evidence supports or contradicts each?” |
| prepare | “give me a one-page history for tomorrow's specialist.” |

and eventually:

> i just finished PT. we tried a different exercise today and stairs felt easier afterward.

the agent drafts an entry, proposes links to existing problems, and gives the patient an opportunity to correct it before saving.

##### the intelligence should be inspectable

every substantive response should distinguish:

- **documented** — explicitly recorded in a source.
- **patient reported** — something the patient described.
- **inferred** — a relationship proposed by the model.
- **unknown** — insufficient evidence.
- **conflicting** — sources disagree.

clicking any claim opens the supporting document, ideally at the relevant page and passage.

this is essential because a 2026 randomized study of 1,298 participants found that people using the tested LLMs performed worse than controls at identifying relevant medical conditions in simulated scenarios. model performance on medical benchmarks didn't translate cleanly into patient decision-making. [Nature Medicine](https://www.nature.com/articles/s41591-025-04074-y)

the initial agent should excel at reconstructing evidence, explaining terminology and preparing questions. diagnostic and treatment recommendations introduce substantially different validation and regulatory requirements.

##### what you've already built

i inspected throughline's MCP implementation. you already have five read-only tools:

- `list_sources`
- `search_records`
- `get_history`
- `get_record`
- `read_attachment`

that's much of the interface an agent needs to navigate your records.

the missing pieces are document understanding, retrieval quality, conversational orchestration, citations, and a local inference runtime.

**none of those require waiting for epic.**

### 6. google's new healthcare AI

there are three distinct google products relevant here, as of december 4, 2026.

| product | access | cost |
|---|---|---|
| [Gemini for Healthcare](https://cloud.google.com/gemini/healthcare) | US enterprise preview for healthcare organizations | sales quote, no public individual price found |
| [MedGemma 2](https://blog.google/innovation-and-ai/technology/health/medgemma-2/) | downloadable model for developers, released december 1 | free model weights under google's terms, compute costs separate |
| [Google Health Coach](https://support.google.com/googlehealth/answer/16998660?hl=en) | eligible US consumers can connect records and ask questions | [$9.99/month or $99/year](https://blog.google/products-and-platforms/products/google-health/google-health-coach/) |

the clinician product you saw was likely either gemini for healthcare or medgemma 2.

**medgemma 2 is particularly interesting for throughline.**

google explicitly developed it for capabilities including FHIR retrieval, clinical record reasoning, medical document understanding and local deployment.

it comes in two sizes:

- **E4B** — smaller, designed for mobile and offline workstations.
- **26B MoE** — larger, more capable, activates approximately 4 billion parameters per token.

[google's technical release](https://www.research.google/blog/introducing-medgemma-2-our-most-capable-open-model-for-health-ai-developers/) · [model card](https://developers.google.com/health-ai-developer-foundations/medgemma/model-card) · [license](https://developers.google.com/health-ai-developer-foundations/terms)

##### can you run it?

i checked your laptop.

| hardware | yours |
|---|---|
| GPU | NVIDIA RTX 4050 laptop |
| VRAM | 6 GB |
| system RAM | 16 GB |

the [quantized E4B packages available through Ollama](https://ollama.com/library/medgemma2/tags) are approximately 6.6–7.5 GB.

a local trial is plausible using a combination of GPU and system memory. it won't fit entirely in your GPU memory, and performance with long medical histories remains untested.

google's model documentation also explicitly requires adaptation and validation before relying on its outputs for clinical applications.

i wouldn't commit to a medically specialized model without benchmarking it against a strong general-purpose model on actual throughline tasks. the most important capabilities here may be chronology, retrieval, source attribution and faithful summarization.

### 7. how i would deploy throughline

this is my strongest architectural opinion.

**a publicly accessible website for discovery. a locally installed application for personal records.**

```text
                throughline website
             download · demo · documentation
                         │
                         ▼
              patient's own device
       ┌────────────────────────────────┐
       │        throughline app         │
       │                                │
       │   encrypted medical database   │
       │   original documents           │
       │   local OCR + search           │
       │   local AI agent               │
       │   timeline + health map        │
       │   year in review               │
       └───────────────┬────────────────┘
                       │
              patient authorization
                       │
            ┌──────────┴──────────┐
            ▼                     ▼
         epic FHIR          athenahealth
```

your infrastructure distributes the application and updates. clinical information travels between the patient's device and their authorized healthcare providers wherever the integration supports that architecture.

##### deployment options

| approach | friction | privacy | assessment |
|---|---|---|---|
| conventional cloud app | very low | requires substantial trust in operator | avoid initially |
| browser-only local storage | low | records can remain local, but browser storage and updates complicate durability | good demo |
| installed desktop app | moderate | strong local control | **best initial release** |
| native mobile app | low after installation | strong local control | best eventual everyday experience |
| self-hosted server | high | strong user control | inappropriate for most patients |

throughline already has a local Node backend and browser interface. i would preserve most of that work and package it into an installable desktop application.

for windows, a Microsoft Store MSIX distribution even includes [free code signing after certification](https://learn.microsoft.com/windows/apps/package-and-deploy/code-signing-options).

##### what needs to change before using real records at scale

the existing prototype stores JSON and documents locally, relying on operating-system protections. it does **not** currently provide application-level encryption.

i would add:

- encrypted local database and attachments
- operating-system-managed keys
- encrypted, user-controlled backups
- restore and device migration
- one-click export to ordinary, documented file formats
- signed software updates
- no advertising SDKs or third-party behavioral analytics
- no automatic transmission of clinical content in error reports

local-first introduces a different failure mode: someone loses their laptop and loses years of medical history. backup and recovery are launch features.

##### an interesting shortcut for mobile

**Apple Health already performs periodic background downloads from supported healthcare institutions.** authorized third-party applications can read supported clinical FHIR records through HealthKit.

that could let an iPhone version of throughline inherit some existing connections without independently implementing every EHR integration.

coverage varies by record type, so we'd need to test whether the available data supports our encounter counts and longitudinal narrative.

[Apple HealthKit clinical records documentation](https://developer.apple.com/documentation/HealthKit/accessing-health-records)

one distribution wrinkle: Apple's [app review guidelines, section 5.1.1(ix)](https://developer.apple.com/app-store/review/guidelines/) generally expect apps handling sensitive healthcare information to be submitted by a legal entity.

### 8. HIPAA and the actual regulatory picture

**being free doesn't exempt an application from health privacy law. storing records locally doesn't automatically exempt it either.**

the encouraging part is that HIPAA applicability depends heavily on the relationship between the application developer and healthcare organizations.

HHS explicitly explains that independently facilitating a patient's requested access to their records does not, by itself, create a business associate relationship.

[HHS guidance on patient-designated applications](https://www.hhs.gov/hipaa/for-professionals/faq/does-hipaa-require-a-covered-entity-to-enter-into-a-business-associate-agreement.html)

a patient-selected, independently distributed personal health application is a plausible architecture for operating outside HIPAA's business associate framework.

however:

| regulation | relevance |
|---|---|
| HIPAA | depends on whether you're acting on behalf of a covered entity |
| FTC Health Breach Notification Rule | potentially directly applicable to a personal record aggregating multiple health information sources |
| state consumer health privacy laws | can cover health information outside HIPAA |
| FDA medical software rules | increasingly relevant if the application makes diagnostic or treatment decisions |

[FTC health app regulatory tool](https://www.ftc.gov/business-guidance/resources/mobile-health-apps-interactive-tool) · [FTC breach notification guidance](https://www.ftc.gov/business-guidance/resources/complying-ftcs-health-breach-notification-rule-0) · [Washington My Health My Data Act](https://www.atg.wa.gov/protecting-washingtonians-personal-health-data-and-privacy)

the architectural objective is to minimize the sensitive information you can access in the first place. the precise legal classification still needs review against the final implementation before public distribution.

even the **request an integration** button deserves thought. a request for a particular specialty clinic could reveal sensitive information. i'd separate integration demand collection from patient records entirely, with an optional, explicitly submitted request.

### 9. the real bottlenecks

| bottleneck | current position |
|---|---|
| epic and athenahealth approval | waiting on external organizations |
| automatic synchronization | existing implementation requires reconnection |
| paper and handwritten records | considerable work, entirely actionable now |
| record reconciliation | multiple representations of one encounter need deduplication |
| reliable local AI | available models, performance and accuracy untested |
| longitudinal reasoning | existing graph provides a foundation |
| installation and recovery | still a developer-oriented prototype |
| patient trust | requires demonstrable privacy and understandable data controls |

there's also an important correction to our earlier epic registration plan.

**the original wrapped-only registration is too narrow for the throughline you now want.**

the current code doesn't request offline access. epic documents confidential-client requirements for refresh tokens, and athenahealth documents its `offline_access` scope. patient authorization can also expire.

[epic OAuth documentation](https://fhir.epic.com/Documentation?docId=patientfacingfhirapps) · [athenahealth authorization](https://docs.athenahealth.com/api/guides/authorize-endpoint) · [SMART authorization specification](https://hl7.org/fhir/smart-app-launch/app-launch.html)

we need to establish which persistent-access configurations each vendor supports for independently distributed native applications. a shared confidential client secret cannot safely be embedded in everyone's downloadable app.

that may be the hardest technical tension between fully local ownership and completely automatic updates.

### 10. what we can build while waiting

i'd sequence development this way.

| priority | feature | dependency |
|---|---|---|
| 1 | import an existing obsidian vault, preserving links, originals and folder context | none |
| 2 | local PDF extraction, OCR and scanned-document review | none |
| 3 | ask throughline, with clickable source citations | local model evaluation |
| 4 | automatically proposed timelines and relationships, with patient approval | none |
| 5 | missing-record tracker and paper-record request workflow | none |
| 6 | encrypted storage, backup, restore and installer | none |
| 7 | automatic EHR synchronization | vendor authorization |
| 8 | mobile companion and cross-device synchronization | architecture decisions |

[year in review is already accessible inside throughline](http://localhost:5173/?wrapped). i verified the local application is running. its sample and personal records remain separate.

i haven't imported your personal vault into the prototype, installed a model, or transmitted any of your records externally.

---

#### the product question i'd spend the most time on

imagine throughline has successfully imported your entire vault, every accessible epic record, every athenahealth appointment, every vision therapy scan.

you wake up tomorrow with that complete history available.

**what is the first question you'd ask it that you cannot satisfactorily answer today?**

i suspect the answer to that question determines more of the product than the choice of EHR integrations, graph visualization, hosting provider, or language model.

## 44 · User · 2026-12-04

I'd ask about my back and holistic approach to solving it since I've seen so many doctors about it. And curious about acupuncture body, where kind of more alternative medicine approaches. But so I guess it's like my longest running health issue from 2018. I would ask about that and what it would propose for doctors, treatment, etc. Can you generate a spec for the product that we want to build? Let's start with a browser-only local storage as a demo. And then we can create the installed desktop app later. With 32 gigs be enough for the model, the smaller model? How many parameters and how many gigs is that? Are there any other open source options? Are all the other options paid? Can you list the prices? Do a little bit of research?

## 45 · User · 2026-12-04

Don't build a demo browser-only demo until we build out this spec, which you need to do research before you build the spec. So don't do the demo last.

## 46 · User · 2026-12-04

I think Amazon has a spec or like look at some of these big tech companies and their templates for creating specs and use that

## 47 · User · 2026-12-04

i made a repo for you to work in [https://github.com/mliu31/throughline.git](https://github.com/mliu31/throughline.git)

## 48 · Assistant · 2026-12-04

*throughline’s first test is whether it can reconstruct eight years of fragmented care and help a patient make a more informed decision about what to do next.*

[**read the product spec on github**](https://github.com/mliu31/throughline#readme)

*Local file · Throughline.pdf*

*Local file · Throughline.docx*

i used [amazon's working backwards PR/FAQ](https://www.aboutamazon.com/news/workplace/an-insider-look-at-amazons-culture-and-processes), supplemented by [atlassian's PRD](https://www.atlassian.com/software/confluence/templates/product-requirements) and [github's spec kit](https://github.com/github/spec-kit/blob/main/templates/spec-template.md).

the eight-page spec covers patient experience, competitive research, alternative medicine, agent capabilities, privacy, deployment, acceptance tests and model economics.

##### local AI costs

**32 GB RAM is sufficient for the smaller quantized medgemma model.** your existing 16 GB may suffice, although your 6 GB GPU remains a constraint.

| model | parameters | download | model fee |
|---|---:|---:|---:|
| MedGemma 2 E4B | 8B total, 4.5B effective | 4.69 GB | $0 |
| Qwen3 4B | 4B | 2.5 GB | $0 |
| Qwen3 8B | 8.2B | 5.2 GB | $0 |
| GPT-OSS 20B | 21B | 14 GB | $0 |

[google](https://developers.google.com/edge/litert-lm/models/medgemma-2) · [qwen](https://ollama.com/library/qwen3) · [openai](https://openai.com/index/introducing-gpt-oss/)

##### hosted AI costs

estimated cost per 100 questions, assuming 10k input and 1k output tokens each.

| model | cost |
|---|---:|
| [GPT-OSS 20B via Groq](https://console.groq.com/docs/model/openai/gpt-oss-20b) | $0.11 |
| [Gemini 3.1 Flash-Lite](https://ai.google.dev/gemini-api/docs/pricing) | $0.40 |
| [Claude Haiku 4.5](https://platform.claude.com/docs/en/about-claude/pricing) | $1.50 |
| [Claude Sonnet 5.5](https://platform.claude.com/docs/en/about-claude/pricing) | $3.00 |

the economics are surprisingly favorable. privacy and answer quality are the harder constraints.

**no demo built.** the repo contains only the specification, ready for our review and iteration.

## 49 · User · 2026-12-04

can u make the spec tighter using /pstack from onlien install lauren tan's plugin and use her technical writing skills and any others you like

## 50 · Assistant · 2026-12-04

*8 pages → 5. 41% fewer words.*

installed [lauren tan’s pstack](https://github.com/cursor/plugins/tree/main/pstack) as a local codex plugin, with all 60 skills. used `technical-writing`, `unslop`, and `experience-first`.

the revised spec leads with the patient experience, consolidates requirements, and makes success measurable.

- [github spec](https://github.com/mliu31/throughline#readme)
- pdf (local file)
- editable word doc (local file)

pushed to `main`. no implementation changes.

## 51 · User · 2026-12-04

I feel like it's just not that good. Like I think you can do way better. Like make it 100 times better. Start with the core problem and the user and an example solution or example problem and just kind of walk through what features we would add based on that

## 52 · Assistant · 2026-12-04

*every clinician owns a fragment of your medical history. you’re the only person expected to remember the whole thing.*

i rewrote the spec around that problem.

it opens with a fictional patient who's had back pain since 2018.

> “have you tried physical therapy?”

she checks yes. that leaves out the part that could change the conversation.

the rest of the spec follows her experience, introducing features as she encounters problems.

- **fragmented records** → a unified longitudinal history
- **missing information** → patient recollections and paper records
- **uncertain outcomes** → conversational exploration with source citations
- **overlapping health issues** → connections across conditions and treatments
- **another new doctor** → a personalized appointment brief
- **new records arriving** → an evolving history
- **looking back** → year in review

technical architecture and model pricing now live in appendices.

**[read the rewritten spec on github](https://github.com/mliu31/throughline#readme)** · pdf (local file) · word (local file)

pushed v0.3 to main. no demo yet.

## 53 · User · 2026-12-04

I feel like it's still focused on the clinicians perspective and I liked what you broke down before. Here

- **clinical evidence** — imaging, examinations, prescriptions, reports.
- **lived experience** — symptoms, functional limitations, observations.
- **historical context** — injuries, prior abilities, circumstances surrounding onset.
- **hypotheses** — possible relationships between seemingly unrelated problems.
- **research** — papers, mechanisms, potential interventions.
- **decisions** — questions for doctors, things to investigate, treatments to try. I wanted to kind of balance both clinicians' opinions and AI forward opinions. And also like woo stuff that are kind of out there, more holistic and kind of more experimental alternative medicine. I don't think you're doing a good job explaining that in the readme. Make it a thousand times better. Take your time. I'm in no rush. I want really high quality work

## 54 · User · 2026-12-05

continue and this was the initial prompt remember. build a working personal health app for **one patient across multiple u.s. health systems**. its home screen is a beautiful, interactive graph in the spirit of obsidian. it should help me answer two questions: **“what’s been happening in this part of my body?”** and **“what’s the whole history of this problem?”**

**give the same graph two perspectives.** in **body systems**, start with systems such as cardiovascular, nervous, and digestive. selecting one reveals the symptoms, conditions, tests, treatments, and visits connected to it. in **problems**, start with my words—*“i get dizzy when i stand up”*—and follow that problem across systems, doctors, and time. let a problem exist before it has a diagnosis or a known system. switching perspectives should keep my selection in view. the same visit or lab result exists once, however many paths lead to it.

**make the connections mean something.** “discussed at,” “tested for,” “prescribed for,” and “i noticed this after” tell different stories. preserve those distinctions. if a doctor investigated a cardiovascular cause, label the connection *investigated*; that alone doesn’t establish a cause. selecting a connection should show who made it, when, and the note, result, or patient entry behind it.

**make it feel like a map i can learn.** use stable positions, legible labels, restrained color, and a quiet canvas. open on a small neighborhood; reveal detail as i explore. when i switch perspectives, keep the selected node anchored and move its neighbors around it. clicking a node opens a side panel with its dated history and sources. **the graph shows how things relate; the timeline shows what happened.**

**make it useful before and after a visit.** import available records through patient-authorized, read-only SMART on FHIR from epic and oracle health millennium; accept a scan from a paper practice. show source coverage and last sync. from any problem, generate an editable, source-linked brief: *why i’m here, what we tried, what happened, what i still need answered.* let me share selected material through a revocable, time-limited browser link. if i’m deciding whom to see next, explain the options using my history and make uncertainty visible.

**preserve my account alongside the clinic’s.** let me take notes before the EHR entry arrives, link the encounter later, and record whether the problem improved or whether i’d see that doctor again. design for a later consent-based ambient scribe: a synthetic transcript should produce a private draft i can check, edit, and approve. keep live recording and EHR write-back for later. all feedback stays private to this one patient.

**prove it with one case.** a patient reports dizziness; one clinician investigates a cardiovascular explanation, another considers a medication effect, and the cause remains open. the chart says *10 mg prescribed*; the patient says *“i took 5 mg because i felt dizzy.”* make both graph perspectives lead to the same evidence. a second doctor opening the shared brief should be able to tell what was considered, what was taken, and what remains unknown. deliver a runnable app with this case and identify which EHR connections passed sandbox tests and which used fixtures.

## 55 · Assistant · 2026-12-05

your earlier instruction paused implementation until spec review. should i treat the original prompt as context for this rewrite or also build the runnable app now?
- rewrite the readme first, hold the build
- rewrite the readme and build the app now

## 56 · User · 2026-12-05

rewrite the readme first, hold the build

## 57 · Assistant · 2026-12-05

*even if every hospital shared every record, you’d still be missing much of your own health story.*

i rewrote the [readme](https://github.com/mliu31/throughline#readme) around that premise.

the six categories now form the product’s foundation. the graph connects them, and AI helps you investigate them.

the rewrite walks through two cases:

- **dizziness** — navigating the same evidence across body systems, clinical opinions, and your own account.
- **back pain since 2018** — reconstructing what changed, challenging AI-generated hypotheses, exploring acupuncture and Reiki, and revisiting decisions as new evidence arrives.

there’s a distinction i particularly wanted to preserve:

> who said it and how well the evidence supports it are separate questions.

that applies equally to clinicians, AI, alternative practitioners, and your own hypotheses.

**[read v0.4 on github](https://github.com/mliu31/throughline#readme)** · markdown (local file)

pushed to main. readme only. build remains paused.

## 58 · User · 2026-12-05

So something also thinking about is that I want this to be, I want to be able to see imaging and own my imaging or like at least a copy of it. But whenever you request like connect, whenever you look at my chart, it's always the report, not the actual imaging. You have to request it manually. Is there a better system for that imaging and owning that? Because I know it takes up a lot of space and it's like you need more compute for that, which is why they tend not to send out the imaging. But to be accessible on like online portal. But what have other people come up with?

## 59 · Assistant · 2026-12-05

*UW Health already lets you download your actual imaging through MyChart. the more interesting problem for throughline is making those images permanently yours, independent of any hospital.*

#### 1. you can access your imaging right now

UW Health has integrated **Nuance PowerShare** into MyChart.

1. open **Test Results** in MyChart.
2. select an MRI, CT, or X-ray.
3. scroll to **View Images / Show Images**.
4. select **Get Images to Share, View or Download**.
5. download the images to your computer.

Most Wisconsin radiology images dating back to **September 1, 2012** are available. That potentially covers your entire back history.

Ophthalmology studies, cardiology images, screening mammograms, and surgical photographs still require separate requests.

[UW Health's official imaging guide](https://bynder.uwhealth.org/asset/1b6530dd-7147-473b-9fb4-977da5ad3bbb/Epic-MyChart-PowerShare-Patient-Guide.pdf)

#### 2. why this is fragmented

there are essentially two separate systems inside a hospital.

| | EHR | PACS |
|---|---|---|
| stores | clinical records and reports | actual medical images |
| standard | FHIR | DICOM |
| access | SMART on FHIR | DICOMweb |
| example | MRI interpretation | every slice of your MRI |

storage and bandwidth contribute to the problem. interoperability and authorization are arguably the bigger bottlenecks.

FHIR has an [`ImagingStudy`](https://hl7.org/fhir/R4/imagingstudy.html) resource that can describe a scan and point to its retrieval endpoint. getting authorization to retrieve the underlying images is a separate problem.

#### 3. what other people have built

| product | what it solves |
|---|---|
| [PocketHealth](https://www.pockethealth.com/) | patient-owned imaging library, automatic new exams at participating facilities, original DICOM downloads, sharing |
| [PowerShare](https://www1.nuancepowershare.com/) | cloud imaging access and exchange between institutions |
| [OHIF](https://ohif.org/) | open-source, browser-based medical imaging viewer |
| [Weasis](https://weasis.org/) | free, open-source desktop viewer for locally stored imaging |

**PocketHealth is particularly worth studying.** its free tier supports downloading original diagnostic-quality images. It also supports automatic delivery of newly released imaging at participating facilities. [Pricing](https://www.pockethealth.com/patients/pricing/) · [Original image format](https://www.pockethealth.com/faqs/whats-included-when-i-request-my-records/)

#### 4. how i'd incorporate this into throughline

imagine opening your back pain graph.

```text
back pain · 2018–present
│
├── 2019 lumbar X-ray
│   ├── radiologist report
│   └── original images ✓
│
├── 2022 lumbar MRI
│   ├── radiologist report
│   ├── original images ✓
│   └── my observations
│
└── 2025 lumbar MRI
    ├── radiologist report
    ├── original images ✓
    └── compare with 2022
```

*illustrative records.*

clicking an MRI opens an interactive viewer alongside the report. scroll through slices, compare studies side by side, bookmark a particular image, and attach your own questions.

the graph would distinguish four states:

- **report only**
- **images available remotely**
- **original images saved locally**
- **images requested**

that distinction matters because having access today doesn't guarantee access ten years from now.

#### 5. storage architecture

i'd keep the originals on the patient's device.

| component | storage |
|---|---|
| original DICOM files | encrypted local folder |
| thumbnails | local cache |
| imaging metadata | local database |
| radiology reports | throughline's existing record |
| backup | optional patient-controlled encrypted storage |

the browser demo could accept DICOM files directly. the eventual desktop application could monitor a designated imaging folder and automatically organize new studies.

ordinary viewing doesn't require running a large AI model. advanced 3D reconstruction and AI interpretation are separate computational problems.

#### 6. the opportunity

what i haven't found yet is a product combining all of these particularly well:

- patient-controlled original imaging
- longitudinal clinical records
- personal observations
- an interactive health graph
- research and competing hypotheses
- local-first AI

and there's a particularly interesting question throughline could eventually help investigate:

> my MRI findings changed between 2022 and 2025. did my symptoms, physical abilities, and treatment responses change alongside them?

that's where owning the images becomes substantially more interesting than having another image viewer.

one legal detail worth knowing — under HIPAA, patients generally have the right to obtain copies of their diagnostic images in their requested format when readily producible. [HHS guidance](https://www.hhs.gov/hipaa/for-professionals/faq/do-individuals-have-a-right-under-hipaa-to-get-copies/index.html)

i haven't changed the spec yet.

## 60 · User · 2026-12-05

I think that is the end goal of what this product is trying to do, just a centralized place with everything health related, not just EHR records or imaging. So that is what we're working towards, but I want to first connect to Epic and Athenahealth and have like paper documents, paper charts that are just scanned in as PDF on the local machine. Let's start there and just like load them all into the homepage. But before you do that, can you update the spec with what we've found, or like what we want to do, what I just said previously? And I also particularly want to build on top of open source things that maybe we could reuse or maybe we just use their code as reference

## 61 · Assistant · 2026-12-05

*the first version should be useful even without AI, a graph, or a single diagnosis.*

updated [throughline v0.5](https://github.com/mliu31/throughline#readme) and pushed to main.

**first milestone**
- connect epic and athenahealth through read-only FHIR.
- import locally stored PDFs and scanned paper charts.
- display everything on one searchable, chronological homepage.
- preserve original documents, source attribution, and sync status.

**open-source foundations**

| project | purpose |
|---|---|
| [SMART JS](https://github.com/smart-on-fhir/client-js) | FHIR authentication and retrieval |
| [PDF.js](https://github.com/mozilla/pdf.js) | document viewing |
| [Dexie](https://github.com/dexie/Dexie.js) | local storage |
| [Fasten](https://github.com/fastenhealth/fasten-onprem) | architectural reference |
| [Tesseract.js](https://github.com/naptha/tesseract.js) | future OCR |
| [OHIF](https://github.com/OHIF/Viewers) | future imaging viewer |

the spec preserves the larger vision — patient-owned imaging, interactive health graph, research, hypotheses, AI, and year in review.

neither authenticated EHR connection has passed sandbox testing yet. implementation remains paused.

## 62 · User · 2026-12-05

is it only uw that shows imaging or all epic customers? did uw document anywhere why they decided to display this to the patients? i don't think this is typical for health sys

## 63 · Assistant · 2026-12-05

*your intuition is directionally right. image access depends on the health system’s implementation of mychart.*

##### who offers it?

| epic customer | actual imaging access |
|---|---|
| [UW Health](https://www.uwhealth.org/medical-records) | view, download, share via PowerShare |
| [Yale Health](https://yalehealth.yale.edu/topic/accessing-images-mychart) | view, download, share |
| [UCSF](https://radiology.ucsf.edu/patient-care/patients/get-my-results) | view and download original DICOM files |
| [University of Toledo](https://mychart.utoledo.edu/MyChart/Authentication/Login?mode=stdfile&option=faq) | reports only |

##### how unusual is it?

a 2020 study contacted 110 US hospitals.

- **89%** provided reports only.
- **11%** provided images depending on the circumstances.

[original study](https://pmc.ncbi.nlm.nih.gov/articles/PMC7277373/)

that's historical evidence. i couldn't find a reliable 2026 national adoption estimate.

##### why did UW implement it?

UW's official patient guide explicitly describes these benefits:

- eliminating physical discs
- long-term image storage
- sharing across medical institutions
- immediate patient access
- easier coordination with care teams

[UW Health PowerShare documentation](https://bynder.uwhealth.org/asset/1b6530dd-7147-473b-9fb4-977da5ad3bbb/Epic-MyChart-PowerShare-Patient-Guide.pdf)

i couldn't find a public internal business case, implementation announcement, or decision memo explaining what prompted UW to adopt it.

##### implications for throughline

UW uses **PowerShare, a separate imaging platform integrated into MyChart.**

that creates an interesting integration opportunity. supporting PowerShare directly could potentially unlock imaging across multiple otherwise unrelated health systems.

the open question is whether PowerShare exposes a patient-authorized API that third-party applications like throughline can use. that's worth investigating independently of Epic FHIR.

## 64 · User · 2026-12-06

export our chat and put in the gh branch

## 65 · User · 2026-12-06

remote
