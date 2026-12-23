import type { Events, HealthEvent } from "../../lib/types.ts";

// What a sentence is about, so a record that speaks of several problems never puts one of them on another's report. A sentence that
// cannot be told apart is left out.
const regions: [string, RegExp][] = ([["hip", "hips?|pelvi[sc]|sacroiliac|si joint|groin|glute\\w*|hamstrings?"], ["back", "lower back|low back|upper back|mid back|back (?:pain|ache|spasms?|injur\\w+|strain|muscles?|surgery|brace|issues?|problems?)|lumb\\w+|thoracic|spin(?:e|al)|sacr(?:um|al)|sciatica"],
  ["neck", "neck|cervical"], ["head", "head|brain|concussi\\w+|headaches?|migraines?|skull"], ["shoulder", "shoulders?|clavicle|rotator cuff"], ["hand", "hands?|fingers?|thumbs?"], ["wrist", "wrists?|carpal"], ["elbow", "elbows?"], ["knee", "knees?|patell\\w+|menisc\\w+"],
  ["foot", "ankles?|foot|feet|toes?|heels?|plantar"], ["chest", "chest|ribs?"], ["eye", "eyes?|vision"], ["ear", "ears?|hearing|tinnitus"], ["jaw", "jaw|tmj"], ["teeth", "teeth|tooth|dental|gums?"], ["skin", "skin|rash|acne|eczema"], ["belly", "stomach|abdom\\w+|bowels?"]] as const)
  .map(([name, words]) => [name, new RegExp(`\\b(?:${words})\\b`, "i")]);
export const regionsIn = (text: string): string[] => regions.filter(([, test]) => test.test(text)).map(([name]) => name);

// Words many problems share, which say nothing about which one is meant.
const common = new Set(("and the with from after before when while for not due its her his their own new old pain pains painful ache aches aching sore soreness problem problems issue issues injury injuries condition disorder disorders disease syndrome symptom symptoms change changes left right bilateral both " +
  "upper lower low high mild moderate severe chronic acute recurrent unspecified specified other type site sites essential primary secondary initial subsequent encounter history personal family state status finding findings body part parts region joint joints muscle muscles back management control health care " +
  "without level feeling fall falls standing walking running stairs day days night morning year years active current general generalized abnormal normal related associated loss swelling weakness stiffness").split(" "));
const wordsOf = (text: string, least: number) => text.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= least && !common.has(word)).map((word) => word.replace(/(?<=..[^s])s$/, ""));
export interface Subject { words: Set<string>; regions: Set<string> }
// Everything a problem is called: its own name, the diagnoses that named it, and the explanations on its chart.
export function subjectOf(built: Events, id: string): Subject {
  const problem = built.problems.find((p) => p.id === id), chart = new Set(built.charts[id]?.events), from = new Set(problem?.records);
  const others = [...built.records.filter((r) => from.has(r.id) && r.type === "Condition").map((r) => r.title), ...built.events.filter((e) => chart.has(e.id) && ["explanation", "injury"].includes(e.kind)).map((e) => e.title)];
  const title = problem?.title ?? "";
  return { words: new Set([...wordsOf(title, 3), ...others.flatMap((one) => wordsOf(one, 5))]), regions: new Set(regionsIn(title).length ? regionsIn(title) : others.flatMap(regionsIn)) };
}
const says = (text: string, words: Iterable<string>) => { const said = new Set(wordsOf(text, 3)); for (const word of words) if (said.has(word)) return true; return false; };

// What a clinician told the patient to do next.
export const advised = /\brecommend/i;
export interface Judge { fits: (sentence: string, e: HealthEvent, mine: boolean) => boolean; names: (sentence: string) => boolean }
export function judgeOf(built: Events, id: string): Judge {
  const own = subjectOf(built, id), others = built.problems.filter((p) => p.id !== id).map((p) => subjectOf(built, p.id)), elsewhere = new Set(built.problems.filter((p) => p.id !== id).flatMap((p) => [...built.charts[p.id]?.events ?? [], ...built.charts[p.id]?.suggested ?? []]));
  // Headaches and a concussion are in one place and belong to one story. A thumb, or anxiety, does not.
  const kin = (o: Subject) => [...o.regions].some((name) => own.regions.has(name)), wordsIn = (list: Subject[]) => new Set(list.flatMap((o) => [...o.words]).filter((word) => !own.words.has(word)));
  const otherWords = wordsIn(others.filter((o) => !kin(o))), kinWords = wordsIn(others.filter(kin)), otherRegions = new Set(others.flatMap((o) => [...o.regions]).filter((name) => !own.regions.has(name)));
  const names = (text: string) => says(text, own.words) || regionsIn(text).some((name) => own.regions.has(name));
  return {
    names,
    fits(sentence, e, mine) {
      const at = regionsIn(sentence), named = names(sentence), inTitle = new Set(e.kind === "scan" ? regionsIn(e.title) : []), titled = new Set(e.kind === "scan" ? wordsOf(e.title, 3) : []);
      if (says(sentence, [...otherWords].filter((word) => !titled.has(word))) || at.some((name) => otherRegions.has(name) && !inTitle.has(name))) return false;
      if (says(sentence, kinWords) && (!named || elsewhere.has(e.id)) && !(e.kind === "scan" && says(e.title, kinWords))) return false;
      if (named) return true;
      // A part of the body the problem is not in. A scan looks at what is around it too.
      if (e.kind !== "scan" && own.regions.size && at.length) return false;
      // What was advised at a visit for this problem alone is about it.
      if (e.kind === "visit" && advised.test(sentence) && !elsewhere.has(e.id)) return true;
      // A note about several problems has to name this one. So does anything a clinic wrote about a visit, since visits wander.
      return !elsewhere.has(e.id) && (mine || ["scan", "injury", "explanation", "treatment"].includes(e.kind));
    },
  };
}
