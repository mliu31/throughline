import { useLayoutEffect, type ComponentType } from "react";
import { useDb } from "../../lib/store.ts";
import { openPopup, Popup } from "../../ui/popup.tsx";

// The sample workspace has no portals to sign in to. A popup about them leads to the person's own workspace instead.
export const personalOnly = <P extends object>(title: string, Real: ComponentType<P>) => function PersonalOnly(props: P) {
  return useDb().demo ? <Elsewhere title={title} /> : <Real {...props} />;
};
function Elsewhere({ title }: { title: string }) {
  useLayoutEffect(() => openPopup("workspace", {}), []);
  return <Popup title={title} />;
}
