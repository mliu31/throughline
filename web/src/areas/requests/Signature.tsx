import { useEffect, useRef, type PointerEvent, type RefObject } from "react";
import { shown } from "../../lib/text.ts";
import { Button } from "../../ui/parts.tsx";
import type { Signed } from "./flow.ts";

export interface SignatureState { typed: boolean; inked: boolean }
// "Sign Here": drawn with a mouse, finger or pen, or the typed name instead. Signed each time, and never saved with the details.
// `before` is a signature from a moment ago, when the patient comes back from the review.
export function Signature({ canvas, name, value: { typed, inked }, before, onInk, onClear, onType }:
  { canvas: RefObject<HTMLCanvasElement | null>; name: string; value: SignatureState; before?: Signed; onInk: () => void; onClear: () => void; onType: () => void }) {
  const ink = useRef(onInk);
  ink.current = onInk;
  useEffect(() => {
    const pen = canvas.current!.getContext("2d")!;
    Object.assign(pen, { lineWidth: 4, lineCap: "round", lineJoin: "round", strokeStyle: "#111" });
    if (!before?.image) return;
    const image = new Image();
    image.onload = () => { pen.drawImage(image, 0, 0); ink.current(); };
    image.src = before.image;
    return () => { image.onload = null; };
  }, [canvas, before]);
  const at = (e: PointerEvent<HTMLCanvasElement>): [number, number] => {
    const box = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - box.left) * e.currentTarget.width / box.width, (e.clientY - box.top) * e.currentTarget.height / box.height];
  };
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pen = e.currentTarget.getContext("2d")!;
    pen.beginPath();
    pen.moveTo(...at(e));
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const pen = e.currentTarget.getContext("2d")!;
    pen.lineTo(...at(e));
    pen.stroke();
    onInk();
  };
  const clear = () => { const el = canvas.current!; el.getContext("2d")!.clearRect(0, 0, el.width, el.height); onClear(); };
  return <fieldset className={"signing" + (inked ? " signed" : "")} aria-label="Signature"><input type="checkbox" name="typedSignature" hidden readOnly checked={typed} /><span className="signhere">Sign Here</span>
    <canvas id="signature" ref={canvas} width={760} height={180} aria-label="Sign here with a mouse, finger or pen" onPointerDown={down} onPointerMove={move} />
    <p className="typedname">{shown(name)}</p>
    <div className="signlinks"><Button look="textbtn signclear" onPress={clear}>Clear</Button><Button look="textbtn signtype" onPress={onType}>Type It Instead</Button><Button look="textbtn signdraw" onPress={onType}>Draw It Instead</Button></div></fieldset>;
}
