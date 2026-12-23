// Paste into javascript_tool on http://localhost:5173. Shows the popup that follows Refresh Data, without refreshing. Reload the page to end it.
// gatherScene("two") two health systems; "one" a single one; "lost" other records missing; "clean" nothing missing; "failed" one failed.
window.gatherScene = async (name) => {
  window.realFetch ||= window.fetch.bind(window);
  const epic = { id: "epic", name: "Epic Hospital System", status: "done", records: 461, added: 46, incomplete: true }, athena = { id: "athena", name: "Test health system", status: "done", records: 938, added: 0, incomplete: false };
  window.G = { finished: true, items: { two: [epic, athena], one: [epic], lost: [epic, athena], clean: [athena], failed: [epic, { ...athena, status: "failed", message: "The portal did not answer." }] }[name] };
  window.fetch = async (url, options) => {
    if (options?.method === "POST") { if (String(url).includes("gather-clear")) window.G = null; return new Response("{}", { headers: { "Content-Type": "application/json" } }); }
    const answer = await window.realFetch(url, options);
    if (!/\/api\/state$/.test(String(url))) return answer;
    const state = await answer.json(); state.gather = window.G;
    if (name === "lost") state.sources.epic.coverage.Goal = { got: 0, complete: false, reasons: [{ code: "http", status: 500 }] };
    return new Response(JSON.stringify(state), { headers: { "Content-Type": "application/json" } });
  };
  const part = (file) => import(performance.getEntriesByType("resource").findLast(({ name }) => new URL(name).pathname.endsWith("/src/" + file)).name);
  await (await part("lib/store.ts")).reload(); (await part("ui/popup.tsx")).openPopup("refresh", { returned: true });
};
"ready";
