import { useEffect, useState } from "react";
import { shown } from "../../lib/text.ts";
import { DoneButton, failure, Popup, PopupFoot } from "../../ui/popup.tsx";
import { original, originalAtHand } from "./reading.ts";

export { RecordPopup as Record } from "./Record.tsx";
export function RawData({ id }: { id: string }) {
  const [data, setData] = useState(() => originalAtHand(id));
  useEffect(() => { if (data === undefined) original(id).then(setData, failure); }, [id, data]);
  return <Popup title="Original Data"><div className="rawdata">{data !== undefined && <pre>{shown(JSON.stringify(data, null, 2))}</pre>}</div></Popup>;
}
export const ViewerMissing = (_: object) => <Popup title="Scan Viewer Not Installed" canClose={false}>
  <p>Your scans are saved. To look at them, run <code>npm run viewer</code> in the throughline folder once, then reload this page.</p><PopupFoot><DoneButton /></PopupFoot></Popup>;
