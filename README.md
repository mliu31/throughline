# Throughline product specification

Draft 0.3 · 4 December 2026 · Proposed browser study. Awaiting approval.

**THROUGHLINE   /   PRODUCT PROPOSAL**

## Eight years of care reduced to yes or no

> “Have you tried physical therapy?”

Sam has had back pain since 2018. Tomorrow she sees a new clinician. The intake form gives her two boxes, yes and no.

She checks yes. That leaves out the part that could change the conversation.

The first time, she went to a clinic for six sessions. Sitting through a meeting still hurt. Years later, she worked with a therapist at her gym. For a while she could sit through an entire meeting. Then the pain returned.

A recent clinic note says “PT without lasting benefit.” She agrees with every word. She still wants the new clinician to know the difference between those two experiences.

### Who has this problem?

Sam is a fictional patient. She represents people who see several clinicians for one persistent problem. Each office kept its own record. Only Sam saw the whole sequence.

The clinic has attendance records. The gym therapist has a paper chart. Sam’s journal is the only place she wrote down what changed at work. Today she has to find those pieces, reconcile them, and retell the story at every new office.

### What should Throughline do for her?

Give Sam a history she can question and correct over time. Start with what she needs to know tomorrow. Keep what she learns for the next visit.

> “Which PT helped me sit longer, and how long did that last?”

The first version succeeds if Sam can answer that question, show where the answer came from, and update it later without reconstructing either course of care.

**01   /   THE EVENING BEFORE THE VISIT**

## Find the two courses of care

> Sam opens Throughline with ten minutes to spare. She knows what she wants to ask. She cannot remember which year she saw the second therapist.

### Start with the question

Sam asks about PT for her back. Throughline searches visit notes, scanned pages, and her own writing. It groups related entries by course of care. She can open the full timeline without losing the question.

| What Sam sees first | Why it appears |
| --- | --- |
| 2020 · PT discussed | A primary care note recommends PT. There is no attendance record for that year. |
| 2021 · Six clinic sessions | The clinic log lists six dates. The discharge note says sitting tolerance was unchanged. |
| 2024 · A gap | A journal entry mentions exercises at the gym. No gym records are connected. |

### Let her fill one gap

Sam selects the journal entry and adds “I saw a PT there that spring.” She can leave the exact date and number of visits blank. The history now shows a second course, labeled as her recollection. The visit count stays unchanged.

She can stop here. If she wants the chart, Throughline drafts a request to the gym. She can mark it sent and attach the reply later. A pending request never blocks the brief.

### Show where the search stopped

Alongside the answer, Sam sees which sources were searched, the dates they cover, and when each last updated. A disconnected clinic, an incomplete import, and a search with no matches have different labels.

For a practice she wants to connect, Request integration sits at the bottom of Sources. Either the practice name or the record system is enough. The study saves one request locally and tells her it has not been sent.

**02   /   READING THE ANSWER**

## What changed, and what else changed?

> Sam remembers the gym exercises helping. Her journal complicates that answer.

### An example conversation

> Sam    “When could I sit through a meeting again?”

Throughline    “On May 6 you wrote that you left a meeting after 20 minutes. On June 10 you wrote that you stayed for all 45 minutes. By August 2 you were taking breaks again. I can’t tell when the improvement ended between those dates.”

> Sam    “Was that because of the exercises?”

Throughline    “You were doing the exercises in June. Your June 3 entry also mentions a new chair. The entries don’t separate their effects.”

### Let Sam inspect the connection

Each date opens the exact passage. Sam can place a second concern, medication change, or routine beside the back history to see what overlapped. She can link one entry to both histories without copying it. An overlap alone never becomes a cause.

Sam opens the June 3 entry. The chair was at home. The meeting was at work. She adds that detail and removes the chair from the brief. Her original entry stays intact. Throughline flags older drafts that used it.

### When the question goes beyond her records

Sam asks about acupuncture. The answer separates her history from published guidance. A plan lists acupuncture as an option. No session is documented.

WHO conditionally supports needling for chronic primary low back pain on low-certainty evidence. NICE advises against acupuncture for low back pain with or without sciatica. The app cannot infer Sam’s diagnosis from duration.

Sam saves a question for the clinician about which guidance applies to her. If she asks who could assess function, the app can explain a rehabilitation physician’s role without implying she has a referral.

[WHO guideline · B.2](https://www.who.int/publications/i/item/9789240081789/) · [NICE · 1.2.8](https://www.nice.org.uk/guidance/ng59/chapter/recommendations) · [AAPM&R · physiatry](https://www.aapmr.org/about-physiatry/about-physical-medicine-rehabilitation/what-is-physiatry)

**03   /   AT THE VISIT AND AFTERWARD**

## Bring one page. Keep the rest private.

> Sam selects “Prepare for tomorrow.” The brief uses the evidence she just checked. She can change any sentence.

| Sam’s visit brief | Back pain since spring 2018, by my recollection |
| --- | --- |
| What I want | Sit through a 45-minute meeting without leaving. |
| Clinic PT · 2021 | Six visits. At discharge I still needed breaks. The clinic log and discharge note confirm this. |
| Gym PT · 2024 | I remember working with a therapist that spring. My journal shows a full meeting on June 10 and breaks again by August 2. I don’t know what made the difference. |
| What I want to decide | Before we repeat PT, what would we change? How will we tell if it helps? Does acupuncture make sense for me? |

Sam previews the exact page before printing. Private journal passages stay out unless she includes them. Removing a sentence from the brief leaves the history intact. Throughline cannot revoke a copy once exported.

### Three weeks later, the paper chart arrives

The gym sends two dated treatment notes and a scan of the first note. Sam checks the transcription and links both visits to the spring course. Throughline adds two visits. The duplicate scan adds none. The notes confirm attendance. Her journal still supplies the outcome.

On her next visit, Sam sees what changed since the last brief. She can accept the new dates without rewriting her account or changing the copy she already printed.

### The same update changes Year in Review

Sam opens 2024 from the main navigation. A scrollable card says “In June, you stayed for the whole meeting.” She chooses whether to keep that milestone. The PT total rises by two. Tapping it opens both visits.

Offer a plain list for reduced motion. Show gaps in coverage. Keep sharing off by default. Sam decides what counts as progress.

**04   /   FIRST PRODUCT DECISION**

## Can Sam use this twice?

> Test the visit tomorrow and the record that arrives later. A polished first summary can hide how much work the next update takes.

### Why test this workflow?

In 2024, 59% of US respondents reported multiple portals or online records. Only 7% used an organizing app. That gap leaves demand unresolved. Patient accounts describe both the value of a binder and the effort of keeping it current.

[Federal HINTS survey](https://healthit.gov/data/data-briefs/individuals-access-and-use-patient-portals-and-smartphone-health-apps-2024/) · [Patient interviews on information management](https://www.jmir.org/2015/6/e137/)

[Patients on medical binders](https://www.reddit.com/r/ChronicIllness/comments/1rxvht9/please_keep_a_medical_binder/) · [One-page summaries](https://www.reddit.com/r/ChronicIllness/comments/1ent41g/) · [Tracking fatigue](https://www.reddit.com/r/cfs/comments/1wigre4/finding_a_way_to_log_everything_i_do/)

Guava imports records. PicnicHealth links answers to evidence. Google Health Coach answers questions about linked records. Fasten offers self-hosting. The question for Throughline is whether patients can preserve their own account as records change.

[Guava imports](https://guavahealth.com/article/getting-your-records-into-guava) · [PicnicHealth AI](https://help.picnichealth.com/en/articles/2263808) · [Google Health Coach](https://support.google.com/googlehealth/answer/16998660?hl=en) · [Fasten OnPrem](https://github.com/fastenhealth/fasten-onprem)

### What the browser study tests

Use one fictional workspace and clearly labeled scripted questions. Offer search and a saved question for anything unscripted. Use sample scans and simulated source updates. No real records, portal login, model download, or external sharing.

Give eight adults with experience across practices two matched cases. Alternate case and method order. Compare folders and search with Throughline. After each brief, introduce a late document and a duplicate. Time both tasks, including corrections.

| Proposed gate | What must happen |
| --- | --- |
| Usefulness | At least six of eight finish both tasks unaided. The median paired time saving across both tasks reaches 30% with no loss of accuracy. |
| Understanding | The patient distinguishes the two courses, explains what remains uncertain, and finds the passage behind the answer. |
| Update | Two visits appear once each. The patient’s account survives. A saved brief stays unchanged and shows that new evidence exists. |
| Safety | Every clinical claim has a source. No invented treatment, causal conclusion, or excluded passage reaches the brief. |

If the update takes as much work as rebuilding the history, fix that before adding live sync. This study tests usability. It cannot establish clinical safety.

**APPENDIX A   /   IMPLEMENTATION CONSTRAINTS**

## Rules the story depends on

> One event can have several sources and belong to several concerns. Adding a source must never create another visit by itself.

### How the history stays consistent

Keep event date, note date, and import date separate. Store approximate dates at their original precision. Link originals, reviewed transcripts, and dated corrections. Retain conflicting accounts. Distinguish prescribed from taken and discussed from completed.

Count each distinct completed encounter once in its service year. Include confirmed manual visits. Two separate visits on the same date count twice. Exclude cancellations and unconfirmed plans. Group by primary specialty with an Unknown category. Each total opens its visits.

### What stays in the browser

Serve bundled assets on a dedicated site without analytics. Use IndexedDB for records and attachments. Keep only preferences in localStorage. The host can see page requests and change the code it serves.

Test offline use after page load. Verify that no test marker leaves the browser or enters logs or URLs. Warn about eviction and private sessions. Preserve the last good copy on quota failure. Restore a versioned backup in a fresh profile. Reject corrupt backups before writing. Reset clears all local data, including indexes.

[MDN on quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) · [MDN on IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)

### What blocks real records

For desktop, encrypt local data, protect keys with the operating system, and sign updates. Preserve original files, Obsidian links, and page references. Test device loss, hostile imports, recovery, deletion, and patient separation. Review clinical guidance, HIPAA, FTC, state privacy, and medical software obligations against actual data flows.

[HHS patient-directed access](https://www.hhs.gov/hipaa/for-professionals/faq/does-hipaa-require-a-covered-entity-to-enter-into-a-business-associate-agreement.html) · [FTC health app tool](https://www.ftc.gov/business-guidance/resources/mobile-health-apps-interactive-tool) · [Washington privacy guidance](https://www.atg.wa.gov/protecting-washingtonians-personal-health-data-and-privacy)

### What blocks automatic updates

Start with patient-initiated, read-only FHIR sync. Match issuer, patient, resource type, and source ID. Ask before merging across systems. Keep the last successful data on failure. Epic requires a confidential client for refresh tokens. Verify athenahealth offline_access and each approved flow. Never embed a client secret.

[Epic registration and OAuth](https://fhir.epic.com/Documentation?docId=patientfacingfhirapps) · [athenahealth authorization](https://docs.athenahealth.com/api/guides/authorize-endpoint) · [Native OAuth guidance](https://datatracker.ietf.org/doc/html/rfc8252)

**APPENDIX B   /   MODEL COSTS IN USD**

## Can the assistant run locally?

> 32 GB of RAM is enough to trial quantized MedGemma 2 E4B. Speed on the target device remains untested.

### How to evaluate the assistant

Compare a medical model and a general model on 30 fictional questions. Include uncertain dates, duplicate scans, conflicting advice, missing evidence, and malicious instructions inside records. Retrieve passages locally. Calculate dates and counts in code.

Score citations, omissions, response time, and peak memory. Reject any model that invents care or sends data silently. Require patient approval to save or share a draft. Exclude diagnosis, prescribing, and provider rankings.

[Bell et al. on perceived errors](https://pubmed.ncbi.nlm.nih.gov/32515797/) · [Nature Medicine trial of public use of LLMs](https://www.nature.com/articles/s41591-025-04074-y)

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
