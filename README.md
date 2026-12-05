# Throughline

**A private, local-first health map for one patient across multiple US health systems.**

> What’s been happening in this part of my body?
>
> What’s the whole history of this problem?

You remember the first time you had to sit down halfway through making breakfast. Your cardiologist remembers the workup. Your pharmacist can see the prescription. Your journal says what you actually took. Years later, the question you care about may be one nobody thought to ask at the time.

Even if every portal shared every record, you’d still be missing the years before the first visit, the things you tried on your own, and the difference between feeling better and getting your life back.

Throughline gives you a place to put those pieces together. Follow a symptom across specialties, ask AI to look for a pattern you missed, read the evidence for an idea, and keep track of what changed your mind. You can do all of that without an appointment on the calendar.

*Product spec · v0.4 · December 5, 2026. The examples are fictional. This repository describes the proposed app. [What’s been tested](#what-has-been-tested) covers the earlier prototype.*

## Start with your own words

> “I get dizzy when I stand up.”

Save that sentence. You don’t need a diagnosis, a body system, or even an exact start date. Add what you remember about breakfast. That’s the first point on your map.

The home screen is an interactive graph in the spirit of Obsidian. It opens on a small neighborhood of labeled connections. As records arrive, you can follow the same history in two directions.

| Start in | Follow the map |
| --- | --- |
| **Problems** | Open *I get dizzy when I stand up*. See the morning you wrote about, the cardiology visit, a blood pressure result, and a later medication review. Follow any of them across systems and years. |
| **Body systems** | Start with cardiovascular, nervous, digestive, or another system. Open cardiovascular to see related symptoms, conditions, tests, treatments, and visits. Follow *investigated* back to the same dizziness history. |

Switch views with the blood pressure result selected. It stays in place while its neighbors rearrange. If you also follow *high blood pressure*, both paths open the same result. Correct its date once and both histories change.

The map should become familiar. Keep positions stable, labels readable, and colors restrained. Reveal more on demand. Keep the path back visible when filters hide surrounding detail. Selecting a point opens its history and sources beside the map. The graph shows how things relate. The timeline orders events by when they happened, even if a note arrived years later.

**Select a line to see why it exists.** A symptom *discussed at* a visit and a condition *tested for* at that visit mean different things. Each connection shows who made it, when, and the passage, result, or entry behind it. Here’s what four lines on this map mean.

| Connection | What you find when you open it |
| --- | --- |
| Dizziness → cardiovascular cause **investigated** | The cardiologist’s visit note explains what they looked for. The cause remains open. |
| Dizziness → medication effect **considered** | A second clinician raised a possibility during medication review. Both explanations stay visible. |
| Lisinopril → **prescribed for** high blood pressure | The order says 10 mg. It tells us what the clinician intended. |
| Dizziness → **I changed what I took after** | Your entry says “I took 5 mg because I felt dizzy.” It tells us what you took and why. It leaves open what caused the dizziness. |

A medication list with a single dose field would force you to delete something true. Throughline keeps both statements. A later prescription, a correction, or a new theory can change the current picture without erasing what anyone said then.

## Six ways to understand one problem

Imagine opening a different question on the same map.

> “My back has hurt since 2018. There was one summer I could sit through a whole movie again. What was different?”

Start with that summer. The app should let you work backward from a good day as readily as from an injury. These six kinds of information belong together. You can add any one of them without filling out the other five.

| What belongs here | What it contributes to this question |
| --- | --- |
| **Clinical evidence** | Open the imaging report, examination findings, prescriptions, and PT discharge note. See the finding separately from what each clinician thought it meant. |
| **Lived experience** | “I stayed for the whole movie. Usually I’m in the aisle after 20 minutes.” Keep symptoms, limits, relief, side effects, and the activities you care about in your words. |
| **Historical context** | Before 2018 you could take long road trips. Around onset you changed jobs and had an injury. Keep approximate dates and the source of each memory. You can leave the cause open. |
| **Hypotheses** | You wonder whether sleep matters. Your PT suspects prolonged sitting. The AI notices a change in commuting. Each idea gets its own history, supporting observations, and counterexamples. |
| **Research** | Attach a paper, a proposed mechanism, a practitioner’s explanation, or a treatment you heard about. See what researchers measured, who they studied, and where the comparison breaks down. |
| **Decisions** | Save what you want to investigate, ask, try, defer, or rule out. Record why, what would count as improvement, and what might change your mind. |

One journal entry can matter to sleep, back pain, and fatigue. Link it to all three. You shouldn’t have to decide which specialty owns it.

## What the AI adds

A summary can tell you that PT happened twice. You want to know why the two periods felt so different. Give the assistant permission to look across the parts of your history you choose, propose its own explanation, and argue against it.

> **You** · My chart says “PT without lasting benefit.” Is that how you’d read it?
>
> **Throughline** · That fits what you wrote in August. It leaves out June. After the first course, the discharge note says sitting was unchanged. During the second, you wrote about finishing a movie. The notes don’t tell us how often that happened.
>
> **You** · What else changed that nobody asked about?
>
> **Throughline** · Your May journal says you started working from home. The first good day you recorded was in June. One possibility is that losing the commute mattered. But you also wrote about a difficult Saturday at home. And the gym therapist’s notes are missing, so I can’t line up the exercises yet.
>
> **You** · I was still commuting twice a week.
>
> **Throughline** · I read “working from home” too broadly. That leaves the commute idea unresolved. Your entries don’t say which days you went in. I can compare the days you remember, or leave it open.

Every factual sentence opens its source. The assistant shows the dates it searched and where records run out. A quiet month in a journal says nothing about whether pain stopped.

Save the commute idea if it interests you. It stays labeled **AI suggestion**. Open it later to see what supported it, what challenged it, and how your correction changed the answer. You can reject the suggestion and keep the comparison. The assistant asks before saving a correction, changing a decision, or sharing anything.

**Who said it and how well the evidence supports it are separate questions.** Repeating a theory in five copied notes adds no independent support.

## Room for unconventional ideas

You should be able to ask about an exercise program, acupuncture, bodywork, an experimental intervention, or an energy practice in the same conversation. You decide which possibilities are worth exploring. Throughline owes you the strongest case it can find, the strongest objection, and an honest account of what nobody has measured.

### “Would acupuncture help me sit through a movie?”

A [Cochrane review](https://www.cochrane.org/evidence/CD013814_acupuncture-chronic-non-specific-low-back-pain-lbp) found better immediate pain and function outcomes for chronic nonspecific low back pain compared with no treatment. Against sham acupuncture, the immediate pain difference fell below the review’s threshold for clinical importance. Those comparisons answer different questions. Neither tells you whether you’ll sit comfortably for two hours in three months.

[WHO](https://www.who.int/publications/i/item/9789240081789/) conditionally includes needling among options for chronic primary low back pain, with low-certainty evidence. [NICE](https://www.nice.org.uk/guidance/ng59/chapter/recommendations) advises against acupuncture for low back pain with or without sciatica. Show both populations and recommendations. Leave applicability open when the record lacks the detail needed to decide.

### “I felt better after Reiki. Do I have to believe the explanation?”

Keep “I slept well that night” exactly as written. Beside it, keep the practitioner’s explanation in their own words. [NCCIH](https://www.nccih.nih.gov/health/reiki) reports inconsistent evidence for health benefits and no scientific evidence for the proposed energy field. You can value the experience and leave the mechanism unresolved.

### “What would make this worth pursuing?”

Compare options against your goal. Show likely benefits, harms, interactions, cost, time, and uncertainty. For experimental ideas, distinguish a theory, a lab finding, a study in people, and a replicated result. Say when safety data are missing. A paper about a mechanism cannot establish a safe dose or a personal treatment plan.

You can decide to wait. You can also record a plan you’ve agreed on, what would make you stop, and when to look back. A month later, Throughline brings back the reason you chose it and asks what actually happened. “I stopped because it cost too much” and “I finished and it didn’t help” should lead to different conversations next year.

### “What else could I be missing?”

Ask the assistant to look outside the approaches already in your chart. It can search for relevant studies by outcome, explain unfamiliar approaches, and show which ideas came from patients, clinicians, or researchers. Each result links to the original paper or account. A study that found no benefit belongs beside one that did. If a search only covered saved papers, say so. Before any external search, preview the query and keep personal records out of it.

### A decision you can come back to

> **June 12 · My decision**
>
> I’m holding off on paying for a course of acupuncture. I care more about sitting through a film than how my back feels for an hour afterward. First I want to see whether the good days lined up with the days I worked from home.
>
> **July 8 · What changed**
>
> I found my old work calendar. Two of the three movies I finished were on office days. I’m less convinced the commute explains it. I still want to compare the two rounds of PT.

That July entry should be visible the next time you ask about your back. The app remembers why you set an idea aside, so the assistant can explain what new evidence would justify bringing it up again.

## When the history changes

- **A paper chart arrives.** Attach a scan and check the transcription against the page. Two dated gym PT visits and a duplicate scan add two visits. The new dates may change the commute hypothesis. Show exactly what changed and let the patient revisit it.
- **A portal catches up.** Link a private note written after a visit to the encounter that arrived later. Keep the original account, whether the problem improved, and whether you’d see that clinician again. Feedback stays private.
- **A source is missing.** Show each practice’s coverage, last successful sync, and gaps. Distinguish an empty search from a disconnected practice or partial import. Draft a paper request and track the reply. At the bottom of Sources, **Request integration** accepts either a practice or an EHR name. The browser study saves it locally and says “Nothing sent.”
- **A year passes.** Open **Year in Review** for a scrollable recap or a quiet list. Explore completed visits by specialty, tap a count to see its visits, and choose your own milestones. “I sat through a movie again” can belong here even if no clinician heard about it. Mark partial years. Fewer appointments alone say nothing about recovery.

## When you want another person involved

From any problem, ask who could help with a specific unresolved question. Explain what each clinician could evaluate, what previous visits already covered, and what remains uncertain. For dizziness, a medication review could clarify the dose history. Reviewing the cardiology findings could clarify which questions were investigated. Neither path presumes a cause. For the movie question, a [rehabilitation physician](https://www.aapmr.org/about-physiatry/about-physical-medicine-rehabilitation/what-is-physiatry) could review how pain affects daily activities across both rounds of PT.

Choose **Prepare a brief**. Edit the four sections, open the sources, and preview exactly what the recipient will see.

| Dizziness on standing | Selected for sharing |
| --- | --- |
| Why I’m here | I get dizzy when I stand up. I want to understand why. |
| What we tried | A cardiologist investigated a cardiovascular explanation. Another clinician considered a medication effect. Both notes are attached. |
| What happened | The order says 10 mg of lisinopril. I reported taking 5 mg because I felt dizzy. I’ve included that sentence from my journal. |
| What I still need answered | What did the workup establish? What remains open? How should we reconcile the prescription with what I took? |

The recipient gets only the approved snapshot and selected excerpts. Source links cannot open the rest of the graph. Exclude private feedback, unrelated problems, and unapproved drafts. A new record flags the brief for review without changing an existing share.

The target is a revocable, expiring browser link. Revocation stops future access. It cannot retrieve a downloaded copy. In the local study, simulate the recipient view and expiry on the same device. External sharing requires a separate privacy and hosting decision.

A future consent-based scribe follows the same rule. Start with a synthetic transcript. Let the patient inspect, edit, approve, or discard its private draft. Live recording and writing to an EHR stay out of scope.

## What has been tested

The earlier local prototype used fictional records for the dizziness case. Its December 3 handoff reports the checks below. **No authenticated vendor sandbox chart import has been verified.** No new integration tests ran for this spec.

| Source | Evidence so far | Still unverified |
| --- | --- | --- |
| [Epic](https://fhir.epic.com/Documentation?docId=patientfacingfhirapps) | Public SMART discovery and local mock reads, including repeat imports | Patient grant and authenticated sandbox read |
| [Oracle Health Millennium](https://docs.oracle.com/en/industries/health/millennium-platform-apis/build-smart-on-fhir-apps/) | Target connector. The fictional case uses sample data. | No Oracle-specific fixture test or sandbox result documented |
| athenahealth | Discovery, preview sign-in screen, and local mock reads | Completed patient authorization and chart read |

Epic and Oracle Health Millennium are the first targets for patient-authorized, read-only SMART on FHIR. Request only the access the selected feature needs. Show coverage per organization. Signing in to one portal cannot establish that you have every outside record.

## How we’ll know the first version works

The proposed browser study uses synthetic records, scripted conversations labeled as examples, and local storage. No live AI or patient data. Compare Throughline with folders and search on matched cases. Start with eight people who manage care across practices. Alternate the order and include time spent correcting the app.

| Give someone this task | What success looks like |
| --- | --- |
| Start with dizziness and switch to cardiovascular. | The selected result stays anchored. Both routes open one source. The person can explain why the cause is still open. |
| Challenge the AI’s commute idea. | The person can find contrary evidence, correct the assumption, and see the revision without changing a source note. |
| Decide whether an unconventional option interests them. | They can distinguish their experience, the proposed mechanism, and the measured outcome. They can explain their choice, including a choice to wait. |
| Return with a late scan and a duplicate. | The correct visits appear once. The patient’s account survives. Affected hypotheses reopen for review. |
| Give a second reader the dizziness brief. | The reader distinguishes prescribed from taken, names both possibilities, and knows the cause remains open. Excluded material stays inaccessible after following every link. Revoked and expired links fail. |

The proposed threshold is that six of eight people complete the patient tasks unaided, with a median paired time saving of at least 30% and no drop in accuracy. Any invented care, unsupported causal claim presented as fact, or disclosure of excluded material fails the study. Eight participants can reveal usability problems. They cannot establish clinical safety.

## Research and implementation notes

<details>
<summary>Patient research and related products</summary>

### Why test this workflow?

In 2024, 59% of US respondents reported multiple portals or online records. Only 7% used an organizing app. That gap leaves demand unresolved. Patient accounts describe both the value of a binder and the effort of keeping it current.

[Federal HINTS survey](https://healthit.gov/data/data-briefs/individuals-access-and-use-patient-portals-and-smartphone-health-apps-2024/) · [Patient interviews on information management](https://www.jmir.org/2015/6/e137/)

[Patients on medical binders](https://www.reddit.com/r/ChronicIllness/comments/1rxvht9/please_keep_a_medical_binder/) · [One-page summaries](https://www.reddit.com/r/ChronicIllness/comments/1ent41g/) · [Tracking fatigue](https://www.reddit.com/r/cfs/comments/1wigre4/finding_a_way_to_log_everything_i_do/)

Guava imports records. PicnicHealth links answers to evidence. Google Health Coach answers questions about linked records. Fasten offers self-hosting. The question for Throughline is whether patients can preserve their own account as records change.

[Guava imports](https://guavahealth.com/article/getting-your-records-into-guava) · [PicnicHealth AI](https://help.picnichealth.com/en/articles/2263808) · [Google Health Coach](https://support.google.com/googlehealth/answer/16998660?hl=en) · [Fasten OnPrem](https://github.com/fastenhealth/fasten-onprem)

</details>

<details>
<summary>Record identity, privacy, and synchronization</summary>

### Record identity and privacy

> One event can have several sources and belong to several concerns. Adding a source must never create another visit by itself.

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

Start with patient-initiated, read-only FHIR sync. Match issuer, patient, resource type, and source ID. Ask before merging across systems. Keep the last successful data on failure. Never promise background sync until the vendor approves the flow. Epic requires a confidential client for refresh tokens. Verify refresh eligibility for each vendor and approved app type. Never embed a client secret.

[Epic registration and OAuth](https://fhir.epic.com/Documentation?docId=patientfacingfhirapps) · [athenahealth authorization](https://docs.athenahealth.com/api/guides/authorize-endpoint) · [Native OAuth guidance](https://datatracker.ietf.org/doc/html/rfc8252)

</details>

<details>
<summary>Assistant evaluation, hardware, and model costs in USD</summary>

### Can the assistant run locally?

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

</details>
