# Throughline product specification

Draft 0.2 · 4 December 2026 · Proposed browser study. Awaiting approval.

**PROPOSED LAUNCH • PATIENT FAQ**

## One page for your next appointment

> "My back has hurt since 2018. What have I tried, what changed, and what should I ask next?"

Throughline brings clinic notes, paper records, and your own observations into one history. Pick a concern and a goal. Check the answer against the original passages, correct it, and choose what your clinician sees.

### What would I bring to the visit?

This fictional brief shows what a patient could print. Each row opens its source in the app.

| My goal | Sit through a full meeting without a break. |
| --- | --- |
| Onset | I remember pain starting in spring 2018. My earliest clinic note here dates to 2020. |
| What I tried | A clinician suggested physical therapy in 2020. The 2023 attendance log lists six sessions. I still need the discharge report. |
| What changed | In 2024 I wrote that I could sit longer. I changed my desk and exercises together, so I cannot tell which helped. |
| Still open | A 2026 plan mentions acupuncture. I have no record of a session. |
| For this visit | Who can review the earlier plans with me? How would we measure whether the next treatment helps me sit longer? |

### Can I challenge the answer?

Yes. Add a dated correction beside the passage. Throughline keeps both accounts, updates the history, and flags any saved brief that used the disputed fact.

### Can it help me compare options?

It can explain who handles a question. A primary care clinician can coordinate plans. A rehabilitation physician can assess function. Neither example implies a referral.

For acupuncture, show where guidance differs. WHO conditionally supports needling for chronic primary low back pain on low-certainty evidence. NICE advises against acupuncture for low back pain with or without sciatica. Duration alone cannot establish which diagnosis fits.

[WHO guideline · B.2](https://www.who.int/publications/i/item/9789240081789/) · [NICE · 1.2.8](https://www.nice.org.uk/guidance/ng59/chapter/recommendations) · [AAPM&R · physiatry](https://www.aapmr.org/about-physiatry/about-physical-medicine-rehabilitation/what-is-physiatry)

**BROWSER STUDY • PROPOSED REQUIREMENTS**

## What the first study includes

> One adult uses a fictional case in one browser. No sign-in, live records, model download, or external sharing.

### Build the history

Let the patient add a visit, a recollection, or a sample scan with a reviewed transcript. Link each claim to its passage and page. Sort by when care happened. Keep the date of the note and the import date separate.

Show each source’s date range and last successful update. Distinguish no matches, disconnected sources, incomplete searches, partial imports, and items awaiting review.

For paper charts, draft a request. Let the patient mark it sent and attach the reply. At the bottom of Sources, Request integration accepts a practice or an electronic health record system. Combine repeat requests. Show "Saved on this device. Nothing sent."

### Prepare the brief

Label guided answers as scripted. For other questions, offer record search and a way to save the question for the visit. Keep prescriptions separate from doses taken.

Exclude private notes by default. Let the patient edit and preview the exact page before printing. Explain that the app cannot revoke copies saved elsewhere.

### Open Year in Review

Give the recap its own navigation entry. Show scrollable cards or a plain list for reduced motion. Let patients pick a milestone in their own words. Never infer recovery from visit counts.

| Example in one year | What the recap shows |
| --- | --- |
| Two completed visits on one day, one PT and one eye care | Two visits. Each specialty gets one. Open either count to see the visit. |
| A scan repeats the PT visit. A new appointment was canceled. | Still two. Count distinct completed encounters by event ID. Use the same IDs as the timeline. |
| One more completed visit lacks a specialty. | Three visits. One under Unknown. Mark partial years and qualify first appearances by available history. |

**INTERNAL FAQ • STUDY DESIGN**

## Does the brief save patients work?

> Compare the time to prepare an accurate brief, including the time spent correcting it.

### Why test this?

In 2024, 59% of US respondents reported multiple portals or online records. Only 7% used an organizing app. Fragmentation alone tells us little about demand.

[Federal HINTS survey](https://healthit.gov/data/data-briefs/individuals-access-and-use-patient-portals-and-smartphone-health-apps-2024/) · [Patient interviews on information management](https://www.jmir.org/2015/6/e137/)

Among 22,889 note readers who answered questions about errors, 21.1% reported a perceived mistake. Patients also describe binders too long for one visit and tracking they cannot sustain. Test whether editing a short brief takes less effort.

[Bell et al. on perceived errors](https://pubmed.ncbi.nlm.nih.gov/32515797/) · [Nature Medicine trial of public use of LLMs](https://www.nature.com/articles/s41591-025-04074-y)

[Patients on medical binders](https://www.reddit.com/r/ChronicIllness/comments/1rxvht9/please_keep_a_medical_binder/) · [One-page summaries](https://www.reddit.com/r/ChronicIllness/comments/1ent41g/) · [Tracking fatigue](https://www.reddit.com/r/cfs/comments/1wigre4/finding_a_way_to_log_everything_i_do/)

Guava imports records. PicnicHealth links answers to evidence. Google Health Coach answers questions about linked records. Fasten offers self-hosting. Our test asks whether adding patient observations changes what people bring to a visit.

[Guava imports](https://guavahealth.com/article/getting-your-records-into-guava) · [PicnicHealth AI](https://help.picnichealth.com/en/articles/2263808) · [Google Health Coach](https://support.google.com/googlehealth/answer/16998660?hl=en) · [Fasten OnPrem](https://github.com/fastenhealth/fasten-onprem)

### How will we compare the two methods?

Recruit eight adults who manage one persistent problem across practices, including a paper or missing source. Give each two matched fictional cases. Alternate case and method order. Use folders and search for one case and Throughline for the other.

Ask each participant to find a conflict, explain an uncertain outcome, and approve a brief. Score both briefs against the same answer key. Collect no personal histories.

| Proposed threshold | Pass condition |
| --- | --- |
| Usability | At least six of eight finish unassisted. The median individual time saving reaches 30% with no drop in checklist accuracy. |
| Evidence | Every clinical claim opens its source. All planted conflicts and missing outcomes stay visible. |
| Print safety | No excluded text, invented care, unsupported cause, diagnosis, or medication instruction appears. |

If the brief saves no time, revise the workflow before adding AI. If patients distrust the wording, test corrections first. This study cannot establish clinical safety.

**RELEASE CRITERIA • PRIVACY AND SYNC**

## What stays on the device?

> The browser study uses fictional data only. Real records require a separate release decision.

### Browser checks before the study

| Test | Required result |
| --- | --- |
| Disconnect after loading | Entry, search, review, print, export, and reset still work. A unique test string never appears in outbound traffic. |
| Run out of space | Warn the patient and retain the last good copy. Explain that private sessions can expire and site data can disappear. |
| Restore a backup | A new browser profile recovers all records, attachments, and links. Reject a corrupt backup before replacing anything. |
| Reset the workspace | Clear records, attachments, drafts, requests, and search indexes. Leave exported files alone. |

Use a dedicated site with bundled assets and no analytics. Keep records out of URLs and logs. Store data in IndexedDB, preferences in localStorage, and version each export. The host sees page requests and can change the code it serves.

[MDN on quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) · [MDN on IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)

### Before importing real records

For desktop, encrypt the local store, protect keys with the operating system, and sign updates. Test device loss, malicious files, patient separation, deletion, and recovery. Preserve originals, Obsidian links, and page references on read-only import.

Review clinical guidance and actual data flows for HIPAA, FTC, state privacy, and medical software obligations. Local storage and free distribution settle none of these questions.

[HHS patient-directed access](https://www.hhs.gov/hipaa/for-professionals/faq/does-hipaa-require-a-covered-entity-to-enter-into-a-business-associate-agreement.html) · [FTC health app tool](https://www.ftc.gov/business-guidance/resources/mobile-health-apps-interactive-tool) · [Washington privacy guidance](https://www.atg.wa.gov/protecting-washingtonians-personal-health-data-and-privacy)

### Before connecting a portal

Start with patient-initiated, read-only FHIR sync. Match by issuer, patient, resource type, and source ID. Ask about possible duplicates across systems. Never merge on date alone.

Epic requires a confidential client for refresh tokens. athenahealth documents offline_access. Verify each approved flow before promising background updates. Never ship a client secret. If sync fails, show the age of the last good copy.

[Epic registration and OAuth](https://fhir.epic.com/Documentation?docId=patientfacingfhirapps) · [athenahealth authorization](https://docs.athenahealth.com/api/guides/authorize-endpoint) · [Native OAuth guidance](https://datatracker.ietf.org/doc/html/rfc8252)

**TECHNICAL REFERENCE • MODEL COSTS IN USD**

## Can the assistant run locally?

> 32 GB of RAM is enough to trial quantized MedGemma 2 E4B. Speed on the target device remains untested.

### How to evaluate the assistant

Compare a medical model and a general model on 30 fictional questions. Include uncertain dates, duplicate scans, conflicting advice, missing evidence, and malicious instructions inside records. Retrieve passages locally. Calculate dates and counts in code.

Score citations, omissions, response time, and peak memory. Reject any model that invents care or sends data silently. Require patient approval to save or share a draft. Exclude diagnosis, prescribing, and provider rankings.

### Local options

| Local candidate | Parameters | Example download | Terms and model fee |
| --- | --- | --- | --- |
| MedGemma 2 E4B | 8B total | 4.69 GB · LiteRT | HAI-DEF · $0 |
| Qwen3 4B | 4B class | 2.5 GB · Ollama | Apache 2.0 · $0 |
| Qwen3 8B | 8.2B total | 5.2 GB · Ollama | Apache 2.0 · $0 |
| gpt-oss-20b | 21B total | 14 GB · Ollama | Apache 2.0 · $0 |

MedGemma has 4.5 billion effective non-embedding parameters. Google reports about 4 to 5 GB of active memory and recommends at least 8 GB of dedicated GPU memory for that path. Test a 6 GB GPU separately. Ollama sizes describe desktop downloads. Hardware and power cost extra.

[Google LiteRT-LM specifications](https://developers.google.com/edge/litert-lm/models/medgemma-2) · [Model card](https://developers.google.com/health-ai-developer-foundations/medgemma/model-card) · [HAI-DEF terms](https://developers.google.com/health-ai-developer-foundations/terms) · [Qwen 4B](https://huggingface.co/Qwen/Qwen3-4B) · [Qwen 8B](https://huggingface.co/Qwen/Qwen3-8B) · [Qwen sizes](https://ollama.com/library/qwen3) · [OpenAI weights](https://openai.com/index/introducing-gpt-oss/) · [Ollama size](https://ollama.com/library/gpt-oss)

### Hosted options

Hosted models receive selected text off-device. Rates per million tokens on 4 December 2026 assume 10,000 input and 1,000 output tokens per question. Estimates exclude retries, extra reasoning, tools, storage, and tax.

| Provider and model | Input | Output | 100 questions |
| --- | --- | --- | --- |
| Groq · gpt-oss-20b | $0.075 | $0.30 | $0.105 |
| Google · Gemini 3.1 Flash-Lite | $0.25 | $1.50 | $0.40 |
| Anthropic · Claude Haiku 4.5 | $1.00 | $5.00 | $1.50 |
| Anthropic · Claude Sonnet 5.5 | $2.00 | $10.00 | $3.00 |

[Groq pricing](https://console.groq.com/docs/model/openai/gpt-oss-20b) · [Google pricing and free tier](https://ai.google.dev/gemini-api/docs/pricing) · [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing)
