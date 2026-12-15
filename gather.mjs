// One run through every portal the patient picked. They sign in to each one. The app opens them in turn and imports what each shares.
// A run lives in memory, for one session and workspace. Records are saved portal by portal, so a stopped run keeps what it has.
const runs = new Map();
const active = ["signing", "importing", "confirm"];
const words = (name) => String(name || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/\p{L}+/gu) || [];

// Import without asking only when the portal's patient is clearly this workspace's patient.
// Twins share a birth date and a last name, so the first name has to match too.
export function samePerson(db, { name, dob }) {
  const [first] = words(db.patient);
  return !!dob && dob === db.birthDate && !!first && words(name)[0] === first;
}

// What went wrong, in words the patient can use. The app's own sentences stay as they are.
export function failed(item, error) {
  const message = error.status ? "Its system answered with an error (" + error.status + "). Try again later."
    : error instanceof TypeError || error.name === "TimeoutError" ? "Its system could not be reached. Try again later." : error.message;
  Object.assign(item, { status: "failed", message });
}

export function start(owner, db, ids) {
  if (db.demo) throw Error("Switch to your personal workspace to get your records.");
  const chosen = [...new Set(Array.isArray(ids) ? ids : [])];
  if (!chosen.length || chosen.some((id) => !Object.hasOwn(db.sources, id))) throw Error("Choose at least one health system from your list.");
  runs.set(owner, { items: chosen.map((id) => ({ id, name: db.sources[id].name, status: "waiting" })) });
}
export function status(owner) {
  const run = runs.get(owner);
  return run ? { items: run.items.map(({ state, key, ...item }) => item), finished: !run.items.some((item) => item.status === "waiting" || active.includes(item.status)) } : null;
}
export const clear = (owner) => runs.delete(owner);
export function stop(owner) {
  for (const item of runs.get(owner)?.items || []) if (item.status === "waiting" || active.includes(item.status)) item.status = "skipped";
}

// The next thing the patient has to do: a portal to sign in to, or an import to check. Empty when the run is over.
export async function next(owner, begin, { skip = "", waiting = () => true } = {}) {
  const run = runs.get(owner);
  if (!run) throw Error("This run has ended. Start again.");
  const skipped = run.items.find(({ id, status }) => id === skip && (status === "waiting" || active.includes(status)));
  if (skipped) skipped.status = "skipped";
  let item = run.items.find(({ status }) => active.includes(status));
  if (item?.status === "importing") return {};
  if (item?.status === "confirm") {
    if (waiting(item.key)) return { confirm: item.key };
    Object.assign(item, { status: "failed", message: "The import waited too long to be checked. Try again." });
    item = undefined;
  }
  for (; (item ||= run.items.find(({ status }) => status === "waiting")); item = undefined) {
    try {
      const url = await begin(item.id);
      Object.assign(item, { status: "signing", state: new URL(url).searchParams.get("state") });
      return { url };
    } catch (error) {
      failed(item, error);
    }
  }
  return {};
}

// Finds the step a portal's answer belongs to. A sign-in started outside the run belongs to none.
export function arrived(owner, state) {
  const item = state && runs.get(owner)?.items.find((each) => each.state === state);
  if (!item) return;
  const fresh = item.status === "signing";
  if (fresh) item.status = "importing";
  return { item, fresh };
}
export const awaiting = (owner, key) => runs.get(owner)?.items.find((item) => item.status === "confirm" && item.key === key);
export function imported(item, before, db) {
  const count = db.nodes.filter((n) => n.source === item.id).length;
  Object.assign(item, { status: "done", records: count, added: Math.max(0, count - before), incomplete: Object.values(db.sources[item.id].coverage || {}).some((result) => result.includes("incomplete")) });
}
