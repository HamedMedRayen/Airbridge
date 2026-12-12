import { useEffect, useRef } from "react";
import Analysts from "./Analysts.jsx";
import useFocusTrap from "../hooks/useFocusTrap.js";
import { CloseIcon, IrisIcon } from "./icons.jsx";

// IRIS — Intelligent Relief Insight System. Floating launcher + frosted panel hosting the three advisors.
// The panel stays mounted when closed (inert), so the conversation is kept.
export default function Iris({ open, setOpen, analysts, advisor, ready }) {
  const panel = useRef(null);
  // must run before the focus trap, which moves focus into the panel (an inert panel cannot take focus)
  useEffect(() => {
    if (panel.current) panel.current.inert = !open;
    document.body.classList.toggle("iris-open", open);
    return () => document.body.classList.remove("iris-open");
  }, [open]);
  useFocusTrap(panel, open, () => setOpen(false));

  return (
    <>
      <button type="button" className={`iris-launcher ${open ? "hidden" : ""}`} onClick={() => setOpen(true)}
        aria-haspopup="dialog" aria-expanded={open} aria-controls="iris-panel" tabIndex={open ? -1 : 0}>
        <IrisIcon width={22} height={22} /><span>Ask IRIS</span>
      </button>
      <div ref={panel} id="iris-panel" className={`iris-panel ${open ? "open" : ""}`} role="dialog" aria-modal="true"
        aria-labelledby="iris-title" aria-hidden={!open}>
        <div className="iris-head">
          <span className="iris-badge" aria-hidden="true"><IrisIcon width={20} height={20} /></span>
          <div>
            <h2 id="iris-title">IRIS</h2>
            <p>Intelligent Relief Insight System · hosts 3 advisors</p>
          </div>
          <button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label="Close IRIS (Esc)"><CloseIcon /></button>
        </div>
        <div className="iris-body">
          {ready && analysts.length
            ? <Analysts analysts={analysts} advisor={advisor} variant="iris" />
            : <p className="muted">IRIS will be ready as soon as the first plan is built.</p>}
        </div>
      </div>
    </>
  );
}
