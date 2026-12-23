import { useLayoutEffect, useRef } from "react";
import { useDb } from "../../lib/store.ts";
import { shown } from "../../lib/text.ts";
import { failure } from "../../ui/popup.tsx";
import { cancelRefresh, followRefresh } from "./follow.ts";
import { progress } from "./rules.ts";

// Keeps up with a refresh that was already importing when the page opened.
export { followRefresh };
// The panel across the top while a refresh is going on.
export function GatherBanner() {
  const at = progress(useDb().gather), bar = useRef<HTMLDivElement>(null);
  // The line's height is told to the page, so a page that fits the window (the Overview) leaves room for it.
  useLayoutEffect(() => {
    const line = bar.current, page = document.documentElement;
    if (!line) return;
    const high = () => page.style.setProperty("--gather-high", line.offsetHeight + parseFloat(getComputedStyle(line.parentElement!).paddingTop) + parseFloat(getComputedStyle(line).marginTop) + "px"), seen = new ResizeObserver(high);
    high(); seen.observe(line);
    return () => { seen.disconnect(); page.style.removeProperty("--gather-high"); };
  }, [!at]);
  if (!at) return null;
  // The circle fills as portals finish. Pointing at it turns it into an X.
  return <div className="gatherbar" ref={bar}><p role="status"><strong>Refreshing your data.</strong> {shown(at.words)}</p>
    <button type="button" className={"gatherring" + (at.moving ? " moving" : "")} aria-label="Cancel refresh" title="Cancel refresh" onClick={() => { cancelRefresh().catch(failure); }}>
      <svg viewBox="0 0 36 36" width="32" height="32" aria-hidden="true"><circle className="track" cx="18" cy="18" r="14" /><circle className="arc" cx="18" cy="18" r="14" pathLength="100" strokeDasharray={at.filled + " 100"} /><path className="cross" d="m13 13 10 10m0-10-10 10" /></svg></button></div>;
}
