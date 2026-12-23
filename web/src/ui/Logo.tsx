// The mark: one line that loops once and carries on. The length of its path is 100, so a rule can draw it in and out.
// `running` sends the line through its loop over and over, on a faint mark that stays: the app's one sign that it is working.
const line = "M6 43C20 43 28 41 35 32C41 24 39 12 32 12C25 12 23 24 29 32C36 41 44 43 58 43";
export const Logo = ({ size = 36, running = false }: { size?: number; running?: boolean }) => <svg className={"logo" + (running ? " running" : "")} width={size} height={size} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
  {running && <path className="rest" d={line} />}<path pathLength={100} d={line} /></svg>;
