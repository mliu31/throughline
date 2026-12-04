# Throughline product specification

Draft 0.1 · 4 December 2026 · Research and review only. Implementation has not been approved.

**PROPOSED LAUNCH ANNOUNCEMENT   /   FUTURE EXPERIENCE**

## Throughline gives patients one history to bring to their next visit

> A patient can ask what changed over years of care, check the evidence and leave with a one-page brief for the next clinician.

A patient walks into a new clinic with a problem that began in 2018. Several clinicians have evaluated it. One practice kept paper charts. The patient remembers what helped for a few weeks, but the records say very little about what happened afterward.

Throughline gives that patient a place to start with a question.

> “I’ve had back pain since 2018. What have I tried, what changed, and who could help me think through the options?”

Throughline assembles the dated evidence across visits, documents and the patient’s own observations. It shows which treatments were discussed, which actually happened and which have a recorded outcome. Each statement opens the passage it came from.

When a record is missing, the patient can add a memory in their own words and request the original later. If two accounts conflict, both remain visible. The patient can correct the summary without changing the original.

The patient chooses one goal for the visit, such as sitting through a workday comfortably. Throughline drafts a brief with relevant history, uncertainties and questions about care options, including complementary approaches. The patient decides what to print.

Year in Review draws on that same history. It can show a milestone in the patient’s words, even if no portal recorded it.

### What this draft asks us to decide

Approve a research prototype for one adult, one browser and a fictional case. Test whether the patient can prepare for a visit with less work and verify the account. Desktop distribution, live connections and real patient data each require a separate decision.

[Amazon’s working backwards method](https://www.aboutamazon.com/news/workplace/an-insider-look-at-amazons-culture-and-processes) · [Atlassian product requirements](https://www.atlassian.com/software/confluence/templates/product-requirements) · [GitHub Spec Kit template](https://github.com/github/spec-kit/blob/main/templates/spec-template.md)

**PATIENT FAQ   /   THE FIRST CONVERSATION**

## How do I trace eight years of care

> The example below is fictional. The 2018 starting point defines the design problem. The visits and outcomes illustrate how an answer should work.

### What would I see first

“What do you want to get back to doing?” The patient can skip this question. If they choose “sit through a full meeting,” the answer uses that goal to decide what to emphasize. They can change it later without retagging records.

| Example evidence | What Throughline may say | What remains open |
| --- | --- | --- |
| 2018  ·  recollection | You remember symptoms starting in spring 2018. The earliest note here is from 2020. | The precise date and cause are unknown. |
| 2020  ·  clinic note | A clinician discussed physical therapy. | A recommendation alone does not establish attendance. |
| 2023  ·  PT record | Six sessions are documented. The discharge report is missing. | Whether the full course was completed is unclear. |
| 2024  ·  journal | You reported longer sitting tolerance after changing your desk and exercises. | The record cannot isolate which change helped. |
| 2026  ·  visit plan | Acupuncture appears in a list of options. | No completed session is documented. Ask before counting it. |

### Who could help me next

Explain the role behind a suggestion. For a question about function across several treatments, describe what a physical medicine and rehabilitation physician evaluates. For coordinating conflicting plans, explain the role of the current primary care clinician. Show what is already in the record and what each discussion could clarify. Never invent a referral or imply that a named provider is available.

### How would it handle acupuncture

Show the disagreement. WHO conditionally includes needling as one part of care for adults with chronic primary low back pain, with low-certainty evidence. NICE advises against acupuncture for low back pain with or without sciatica. The patient’s diagnosis cannot be inferred from duration. Ask which guideline population fits, what outcome would matter and how a clinician would assess risks and benefit.

[WHO guideline · B.2](https://www.who.int/publications/i/item/9789240081789/) · [NICE · 1.2.8](https://www.nice.org.uk/guidance/ng59/chapter/recommendations) · [AAPM&R · physiatry](https://www.aapmr.org/about-physiatry/about-physical-medicine-rehabilitation/what-is-physiatry)

**PATIENT FAQ   /   EVERYDAY USE**

## What happens between appointments

> Each new item should improve the story without creating a second job for the patient.

### Will I have to enter everything again

In the proposed demo, start with a fictional history. Add a missing visit or note, or attach a sample scan with a reviewed excerpt. Later, a read-only folder import should preserve originals, Obsidian links, dates and page references. A scan, its transcription and its summary can describe the same event.

### How do I know what is missing

Every source shows the period represented, last successful update, gaps and next action. Separate “no matches” from “not connected,” “not searched,” “partial import” and “needs review.” A paper office can remain on the list even before any records arrive.

For a paper practice, create an editable request, mark it sent manually, then attach the response. For a missing connection, enter either a practice or an EHR name. The demo saves that request locally and explicitly says nobody has received it.

### Can I disagree with my chart

Yes. Open the passage, add a dated correction and see both accounts together. Preserve “prescribed” and “taken” as distinct facts. A correction should update summaries that use the fact and flag saved drafts that depend on the corrected fact.

### What can I take to a new doctor

Preview one page containing the patient’s goal, onset, key changes, prior approaches and responses, open questions and selected sources. Remove sensitive details before printing. The complete record stays private. A saved copy outside the app cannot be revoked.

### Where does Year in Review fit

Open it directly from navigation or after reviewing the timeline. Count each confirmed encounter once, including separate same-day visits. Break down specialties with an explicit unknown category. A new specialty means first seen in the available records. Label incomplete years and let the patient inspect every count.

Include patient-selected milestones and unresolved questions. Never equate fewer visits with recovery. Offer a quiet summary in place of celebratory cards. Keep annual sharing off by default.

**INTERNAL FAQ   /   EVIDENCE AND POSITIONING**

## Why would someone switch

> The strongest reason to try Throughline is a difficult appointment coming up. The clearest reason to return is that the next visit starts where the last one ended.

### Who feels this problem most acutely

Start with adults managing one persistent problem across multiple practices, with at least one missing or paper source. A person who can answer their questions from a single portal is a poor first test. Caregivers and multi-person accounts need separate identity and permission designs.

### What does the research support

In a 2024 US survey, 59% of individuals reported multiple portals or online records and 7% used an organizing app. That gap does not establish demand. Interviews with patients and clinicians describe the work of moving information among paper, memory and disconnected systems. Measure labor saved, including time spent correcting the app.

[Federal HINTS survey](https://healthit.gov/data/data-briefs/individuals-access-and-use-patient-portals-and-smartphone-health-apps-2024/) · [Patient interviews on information management](https://www.jmir.org/2015/6/e137/)

In a survey of 22,889 people who had read clinical notes and answered error questions, 21.1% perceived a mistake. Reports were patient perceptions. They justify making corrections easy and preserving the original account. A randomized study of 1,298 people using simulated scenarios also cautions against assuming a medically capable model improves patient decisions.

[Bell et al. on perceived errors](https://pubmed.ncbi.nlm.nih.gov/32515797/) · [Nature Medicine trial of public use of LLMs](https://www.nature.com/articles/s41591-025-04074-y)

In patient discussions, a binder can be invaluable for reconstructing care yet too long for a specific appointment. Other patients describe abandoning tracking when it becomes work. These accounts suggest design tests, not prevalence estimates.

[Patients on medical binders](https://www.reddit.com/r/ChronicIllness/comments/1rxvht9/please_keep_a_medical_binder/) · [One-page summaries](https://www.reddit.com/r/ChronicIllness/comments/1ent41g/) · [Tracking fatigue](https://www.reddit.com/r/cfs/comments/1wigre4/finding_a_way_to_log_everything_i_do/)

### What is already available

Guava combines portal sync with file import. PicnicHealth lets people inspect the evidence behind answers. Google Health Coach can answer questions about linked records. Fasten offers a self-hosted record manager. Our hypothesis is that people will choose an inspectable, locally owned history that also captures what happened outside clinical care.

[Guava imports](https://guavahealth.com/article/getting-your-records-into-guava) · [PicnicHealth AI](https://help.picnichealth.com/en/articles/2263808) · [Google Health Coach](https://support.google.com/googlehealth/answer/16998660?hl=en) · [Fasten OnPrem](https://github.com/fastenhealth/fasten-onprem)

### Which assumption could overturn the design

If patients mainly want a clinician to choose a treatment, a better timeline alone will disappoint them. Test whether a comparison of options, risks, evidence quality and unanswered questions helps them reach a decision with their clinician. Ask which part of that discussion the brief still leaves them to reconstruct.

**INTERNAL FAQ   /   RELEASE BOUNDARIES**

## What belongs in the first browser study

> Test the whole path from a question to a verified brief with fictional records. Keep the browser study usable without a model download or a portal account.

| Priority | Required behavior | Acceptance example |
| --- | --- | --- |
| P0   Story | A dated timeline combines sources. Keep event date, document date and import date separate. | A note written in 2026 about spring 2018 appears at the approximate onset. It retains both dates. |
| P0   Evidence | Open each factual claim at its source. Keep the original, a reviewed transcription and any correction linked. | A scan and its summary describe one visit. Two confirmed visits on one date count twice. |
| P0   Ask | Offer guided questions with visibly scripted answers. Show supporting, conflicting and missing evidence. | A question about a treatment discussed but never confirmed returns “completion unknown.” |
| P0   Brief | Generate an editable, printable one-page brief. Preview the exact output and exclude private notes by default. | The patient omits a sensitive paragraph. It remains absent from print and still exists in the local record. |
| P0   Control | Add a visit, flag a gap, export the workspace, restore it and clear all local records. | A failed restore leaves the prior workspace intact. A reset removes derived indexes and attachments. |
| P0   Review | Use the same event identifiers for Year in Review and the timeline. Show a simple list if motion is reduced. | Each count opens its underlying entries. No fictional milestone appears in a patient workspace. |
| P0   Requests | Accept either clinic or EHR name. Collapse repeat requests and separate them from clinical history. | The demo says “Saved on this device.” No network request is sent. |

### What is deliberately deferred

No real patient imports, unattended portal sync, public sharing links, provider rankings, prescribing, diagnostic conclusions or production AI in the browser study. Automated handwriting extraction and the installed desktop app follow separate validation. The existing local prototype remains available as a reference.

### What happens if a user asks an unscripted question

Say that the study supports guided examples. Offer search over the sample sources and a way to save the question for the visit. Never display a canned answer as personal analysis.

**INTERNAL FAQ   /   PRIVACY AND ARCHITECTURE**

## Where does the record live

> Host the interface on a dedicated origin. Keep the browser study synthetic and isolate it from the existing demo, other applications and third-party scripts.

### What does local mean in the browser

Use IndexedDB for structured facts and attachments, with a versioned export format. Reserve localStorage for small preferences. Show storage availability and handle quota failures without discarding the previous record. Site data can be cleared or evicted. Private browsing may be temporary. A request for persistent storage is not a backup.

The host can see ordinary page requests and can change code served in a later update. Keep data out of URLs, logs, analytics and crash reports. Bundle assets locally. Test network traffic with a unique fictional marker. Do not promise that a website operator is technically incapable of accessing records.

[MDN on quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) · [MDN on IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)

### How will a later installed app stay current

Move the portable workspace into an encrypted local store with operating-system key protection, signed updates and tested backup recovery. Recognize reimports by issuer, patient, resource type and source ID. A possible match across systems prompts review. A date match alone never merges visits.

Start with read-only, user-initiated sync. Epic documents a confidential client requirement for refresh tokens. athenahealth documents offline_access. Verify each vendor’s approved native flow before promising background refresh. Never embed a reusable client secret in distributed software. If refresh fails, retain the last good data and show its age.

[Epic registration and OAuth](https://fhir.epic.com/Documentation?docId=patientfacingfhirapps) · [athenahealth authorization](https://docs.athenahealth.com/api/guides/authorize-endpoint) · [Native OAuth guidance](https://datatracker.ietf.org/doc/html/rfc8252)

### What blocks a real patient release

Threat-model device loss, a compromised update, malicious imported documents and unintended exports. Require tested recovery, deletion, patient separation and a clinical review of guidance. Patient-directed access alone does not create a HIPAA business associate relationship. Free distribution and local storage do not settle FTC, state privacy or medical software obligations. Review actual data flows and intended uses before release.

[HHS patient-directed access](https://www.hhs.gov/hipaa/for-professionals/faq/does-hipaa-require-a-covered-entity-to-enter-into-a-business-associate-agreement.html) · [FTC health app tool](https://www.ftc.gov/business-guidance/resources/mobile-health-apps-interactive-tool) · [Washington privacy guidance](https://www.atg.wa.gov/protecting-washingtonians-personal-health-data-and-privacy)

**APPENDIX A   /   DECISION CRITERIA**

## How will we know this helps

> The primary measure is the time to a correct, patient-approved brief. A faster summary that invents a treatment fails.

### How should the first test run

Recruit eight adults with multi-practice care experience for a formative study. Give each two matched fictional histories. Alternate which case and which method comes first. Compare ordinary folders and search with the proposed guided experience. Ask participants to find a discrepancy, explain one uncertain outcome and prepare a brief. Record corrections and time, without collecting their private histories.

| Proposed gate | How to judge it before expanding scope |
| --- | --- |
| Useful | At least 6 of 8 finish unassisted. Median paired preparation time falls by at least 30% with no reduction in checklist accuracy. |
| Traceable | Every factual clinical statement in the test briefs opens supporting evidence. All seeded conflicts and missing outcomes remain visible. |
| Safe to share | No omitted text in any exported brief. No fabricated visits, causal claims, medication instructions or unsupported diagnoses. |
| Recoverable | Restore all test records, source links and attachments on another browser profile. A corrupt file produces a clear error and no partial overwrite. |
| Local | No test marker leaves the browser during entry, search, review, export or reset. Disconnecting after page load leaves all core tasks usable. |

### When should an agent take over

After the guided study, compare a general model and a medical model on the same 30 synthetic questions. Include ambiguous dates, duplicated scans, conflicting advice, absent evidence and hostile text inside a document. Use code for counts and dates. Retrieve relevant passages locally. Show the source, date and uncertainty for each claim.

Reject any candidate that invents a treatment or silently transmits data. Measure citation accuracy, omissions, time to first answer and peak memory on target hardware. The agent may draft an entry. Saving, sending and sharing require an explicit patient action.

### What would change the plan

If people prepare good briefs just as quickly with folders, revisit the workflow before adding AI. If they value the narrative but distrust its wording, test editing and provenance first. The eight-person study informs product direction and cannot establish clinical safety.

**APPENDIX B   /   MODEL RESEARCH   /   USD**

## What would the model cost

> 32 GB of system RAM is enough for a local trial of quantized MedGemma 2 E4B. It does not guarantee fast browser inference or increase dedicated GPU memory.

### What fits locally

Google reports 8.0 billion total parameters, including per-layer embeddings, and 4.5 billion effective non-embedding parameters. Its mixed 4-bit and 8-bit LiteRT-LM build downloads at 4.69 GB and uses about 4–5 GB of active memory under the published conditions. Long inputs, the browser and other applications need additional memory.

| Local candidate | Parameters | Example download | Terms and model fee |
| --- | --- | --- | --- |
| MedGemma 2 E4B | 8B total | 4.69 GB · LiteRT | HAI-DEF · $0 |
| Qwen3 4B | 4B class | 2.5 GB · Ollama | Apache 2.0 · $0 |
| Qwen3 8B | 8.2B total | 5.2 GB · Ollama | Apache 2.0 · $0 |
| gpt-oss-20b | 21B total | 14 GB · Ollama | Apache 2.0 · $0 |

These are open-weight models. Local inference incurs hardware and electricity costs. Ollama sizes are desktop examples, not browser compatibility claims. Google recommends 8 GB or more of dedicated GPU memory for the discrete GPU path. A 6 GB GPU needs a separate feasibility test. Start with short retrieved excerpts and measure on the actual device.

[Google LiteRT-LM specifications](https://developers.google.com/edge/litert-lm/models/medgemma-2) · [Model card](https://developers.google.com/health-ai-developer-foundations/medgemma/model-card) · [HAI-DEF terms](https://developers.google.com/health-ai-developer-foundations/terms) · [Qwen 4B](https://huggingface.co/Qwen/Qwen3-4B) · [Qwen 8B](https://huggingface.co/Qwen/Qwen3-8B) · [Qwen sizes](https://ollama.com/library/qwen3) · [OpenAI weights](https://openai.com/index/introducing-gpt-oss/) · [Ollama size](https://ollama.com/library/gpt-oss)

### What would a hosted alternative cost

Standard text rates per million tokens, checked 4 December 2026. Estimate for 100 questions at 10,000 input and 1,000 output tokens each, excluding retries, extra reasoning, tools, storage and taxes. Hosted inference would send selected text off-device.

| Provider and model | Input | Output | 100 questions |
| --- | --- | --- | --- |
| Groq · gpt-oss-20b | $0.075 | $0.30 | $0.105 |
| Google · Gemini 3.1 Flash-Lite | $0.25 | $1.50 | $0.40 |
| Anthropic · Claude Haiku 4.5 | $1.00 | $5.00 | $1.50 |
| Anthropic · Claude Sonnet 5.5 | $2.00 | $10.00 | $3.00 |

[Groq pricing](https://console.groq.com/docs/model/openai/gpt-oss-20b) · [Google pricing and free tier](https://ai.google.dev/gemini-api/docs/pricing) · [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing)
