import { createContext, Suspense, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { makeMemory } from "../lib/store.ts";
import { shown } from "../lib/text.ts";
import { popupNow, type PopupName, type PopupProps } from "../popups.ts";
import { Icon, type IconName } from "./Icon.tsx";

// One popup at a time, opened by name from anywhere: openPopup("record", { id }). With { back: true } it gets an arrow back to the one
// that was open, which is drawn again as it was first opened.
type Entry = { [N in PopupName]: { name: N; props: PopupProps[N] } }[PopupName] & { key: number; title?: string };
const open = makeMemory<Entry[]>([]), message = makeMemory("");
let count = 0, opener: Element | null = null;
export function openPopup<N extends PopupName>(name: N, props: PopupProps[N], { back = false } = {}) {
  message.set("");
  if (!popupOpen()) opener = document.activeElement;
  const entry = { name, props, key: ++count } as unknown as Entry;
  open.set((was) => back ? [...was, entry] : [entry]);
}
export const closePopup = () => { message.set(""); open.set([]); };
export const goBack = () => { message.set(""); open.set((was) => was.slice(0, -1)); };
export const popupOpen = () => open.get().length > 0;
// What the popup behind this one is called, for "Back to …". Nothing when there is none.
export const cameFrom = () => open.get().at(-2)?.title;
export const popupName = () => open.get().at(-1)?.name;

// What went wrong is said in the open popup, or as a message at the bottom when none is open.
export function failure(error: unknown) {
  const words = error instanceof Error ? error.message : String(error);
  if (popupOpen()) message.set(words); else note(words);
}
export const clearFailure = () => message.set("");
const toast = makeMemory<{ words: string; show: boolean }>({ words: "", show: false });
let timer: ReturnType<typeof setTimeout>;
export function note(words: string) {
  toast.set({ words, show: true });
  clearTimeout(timer);
  timer = setTimeout(() => toast.set({ words, show: false }), 4300);
}
export const clearNote = () => { clearTimeout(timer); toast.set((was) => ({ ...was, show: false })); };
export function Toast() {
  const [{ words, show }] = toast.use();
  return <div id="toast" role="status" className={show ? "show" : undefined}>{words}</div>;
}

const FormInside = createContext<(here: boolean) => void>(() => {});
// The line a popup says its troubles on. A form has its own, above its button, and the popup then leaves its own out.
export const ErrorLine = () => { const [words] = message.use(); return <p className="error" role="alert">{words}</p>; };
export function FormError() {
  const tell = useContext(FormInside);
  useLayoutEffect(() => { tell(true); return () => tell(false); }, [tell]);
  return <ErrorLine />;
}
const ClosingRules = createContext<{ onClose: (work: (() => void) | null) => void }>({ onClose: () => {} });
// Work to do when the popup goes away, however it does: stop a reading, cancel an import.
export function useOnClose(work: () => void) {
  const { onClose } = useContext(ClosingRules);
  useEffect(() => { onClose(work); });
}

interface HeadProps { title: string; back?: (() => void) | false; canClose?: boolean; beforeTitle?: ReactNode; afterTitle?: ReactNode }
// A popup's title row: the arrow back, the title, and the X.
export function PopupHead({ title, back, canClose = true, beforeTitle, afterTitle }: HeadProps) {
  const [entries] = open.use(), goes = back === false ? undefined : back || (entries.length > 1 ? goBack : undefined);
  return <div className="dialoghead">
    {goes && <button type="button" className="iconbtn dialogback" title="Back" aria-label="Back" onClick={goes}><Icon name="back" size={17} /></button>}
    {beforeTitle}<Heading slot="title" level={2}>{shown(title)}</Heading>{afterTitle}
    {canClose && <button type="button" className="iconbtn" data-act="close" title="Close" aria-label="Close" onClick={closePopup}><Icon name="close" size={17} /></button>}
  </div>;
}
// What every popup is made of. `canClose={false}` leaves out the X when its own buttons already let the person out. `head` replaces the
// title row for a popup that draws its own with <PopupHead>.
export function Popup({ children, head, ...rest }: HeadProps & { children?: ReactNode; head?: ReactNode }) {
  const { title } = rest;
  useEffect(() => { const here = open.get().at(-1); if (here) here.title = title; }, [title]);
  const [form, setForm] = useState(0), [tell] = useState(() => (here: boolean) => setForm((n) => n + (here ? 1 : -1)));
  return <FormInside.Provider value={tell}>{head ?? <PopupHead {...rest} />}{children}{!form && <ErrorLine />}</FormInside.Provider>;
}
// A popup's buttons, the main one last, at the bottom right.
export const PopupFoot = ({ children }: { children: ReactNode }) => <div className="popupfoot">{children}</div>;
// A popup with nothing left to do ends with this check, last in its foot. It replaces the X, so that popup is `canClose={false}`.
export const DoneButton = ({ onPress = closePopup, icon = "check" }: { onPress?: () => void; icon?: IconName }) =>
  <button type="button" className="btn primary donebtn" title="Done" aria-label="Done" onClick={onPress}><Icon name={icon} size={18} /></button>;

export function PopupHost() {
  const [entries] = open.use(), entry = entries.at(-1), up = !!entry;
  // Closed after moving between popups, the keyboard goes back to what opened the first one. After a single popup it is there already.
  useEffect(() => {
    if (up) return;
    const late = setTimeout(() => { if (document.activeElement === document.body && opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }); }, 60);
    return () => clearTimeout(late);
  }, [up]);
  if (!entry) return null;
  // Nothing is drawn until the popup's own code is here, so an empty one never flashes.
  return <Suspense fallback={null}><OpenPopup key={entry.key} entry={entry} /></Suspense>;
}
function OpenPopup({ entry }: { entry: Entry }) {
  const [rules] = useState(() => { let work: (() => void) | null = null; return { onClose: (next: (() => void) | null) => { work = next; }, run: () => { const last = work; work = null; last?.(); } }; });
  useEffect(() => () => rules.run(), [rules]);
  // Chosen once: a different component halfway would lose what was typed.
  const [Content] = useState(() => popupNow(entry.name) as ComponentType<Record<string, unknown>>);
  // A press outside closes it, like its X, also while a list or menu it opened is open. React Aria would close only the list. A press that
  // started inside (selecting text, say) does not. Heard on the window, before anything else can stop it.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let started = false;
    const outside = (e: MouseEvent) => {
      const popup = box.current?.querySelector(".dialog"), at = popup?.getBoundingClientRect();
      // A list or menu is drawn over the page, not inside the popup. Its clear sheet covers everything, so where the press landed decides.
      return !!at && e.target instanceof Element && !popup!.contains(e.target) && !e.target.closest("[data-placement]") && !(e.clientX >= at.left && e.clientX <= at.right && e.clientY >= at.top && e.clientY <= at.bottom);
    };
    const press = (e: PointerEvent) => { started = e.button === 0 && outside(e); }, click = (e: MouseEvent) => { if (started && outside(e)) closePopup(); started = false; };
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("click", click, true);
    return () => { window.removeEventListener("pointerdown", press, true); window.removeEventListener("click", click, true); };
  }, []);
  return <ModalOverlay ref={box} className="backdrop" isOpen onOpenChange={(now) => { if (!now) closePopup(); }}>
    <Modal className="dialogframe"><Dialog className="dialog"><ClosingRules.Provider value={rules}><Content {...entry.props as Record<string, unknown>} /></ClosingRules.Provider></Dialog></Modal>
  </ModalOverlay>;
}
