import { useEffect, useRef } from "react";
import useFocusTrap from "../hooks/useFocusTrap.js";
import { GLOSSARY } from "./InfoTip.jsx";
import { CloseIcon } from "./icons.jsx";

const STEPS = [
  ["Pick a safety level", "Speed first, Balanced or Safety first. Safer means fewer flights through bad weather, but sometimes less aid arrives."],
  ["Choose what goes wrong", "A storm, a damaged runway, closed airspace, a broken aircraft… Use a quick preset or tick the problems one by one."],
  ["Click “Replan” and read the results", "See how much aid still arrives in 48 hours, and which airfields get everything or come up short."],
  ["Ask IRIS to explain", "Open “Ask IRIS” in the navigation bar and pick an advisor. They explain any result in plain words, in English or French."],
];

export default function HowToUse({ open, onClose }) {
  const box = useRef(null);
  useFocusTrap(box, open, onClose);
  useEffect(() => { document.body.classList.toggle("modal-open", open); return () => document.body.classList.remove("modal-open"); }, [open]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} className="modal" role="dialog" aria-modal="true" aria-labelledby="howto-title">
        <div className="modal-head">
          <h2 id="howto-title">How to use AirBridge</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close the guide (Esc)"><CloseIcon /></button>
        </div>
        <p className="muted">Plan relief flights for four aircraft, see what each problem costs, and how the plan recovers. Four steps:</p>
        <ol className="howto-steps">
          {STEPS.map(([title, text], i) => (
            <li key={title}><span className="step-num" aria-hidden="true">{i + 1}</span><div><strong>{title}</strong><p>{text}</p></div></li>
          ))}
        </ol>
        <details className="glossary">
          <summary>Words you will see</summary>
          <dl>
            {Object.entries(GLOSSARY).map(([k, v]) => { const [term, ...rest] = v.split(": "); return <div key={k}><dt>{term}</dt><dd>{rest.join(": ").replace(/^./, (c) => c.toUpperCase())}</dd></div>; })}
          </dl>
        </details>
        <p className="small muted">The equations behind every figure are in <strong>Lab → How every number is calculated</strong>, and the test against a year of real weather on the <strong>Validation</strong> page.</p>
        <div className="modal-foot"><button type="button" className="primary" onClick={onClose}>Got it</button></div>
      </div>
    </div>
  );
}
