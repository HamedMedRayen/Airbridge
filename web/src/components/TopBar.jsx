import { useEffect, useState } from "react";
import { ArrowUpIcon, HelpIcon, IrisIcon } from "./icons.jsx";
import logoMark from "../assets/logo-mark.png";
import logoWordmark from "../assets/logo-wordmark.png";

export const SECTIONS = [
  { id: "planner", label: "Planner" },
  { id: "map", label: "Map" },
  { id: "results", label: "Results" },
  { id: "schedule", label: "Schedule" },
  { id: "impact", label: "Impact" },
  { id: "lab", label: "Lab" },
  { id: "advisors", label: "Advisors" },
  { id: "graph", label: "Graph" },
];

export function scrollToSection(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

// Highlights the section that is currently in the middle band of the screen.
function useActiveSection(ready) {
  const [active, setActive] = useState("");
  useEffect(() => {
    if (!ready || typeof IntersectionObserver === "undefined") return;
    const seen = new Map();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting);
      const first = SECTIONS.find((s) => seen.get(s.id));
      setActive(first ? first.id : "");
    }, { rootMargin: "-35% 0px -55% 0px" });
    SECTIONS.forEach((s) => { const el = document.getElementById(s.id); if (el) io.observe(el); });
    return () => io.disconnect();
  }, [ready]);
  return active;
}

export default function TopBar({ ready, onHelp, onIris }) {
  const active = useActiveSection(ready);
  const go = (id) => (e) => { e.preventDefault(); scrollToSection(id); };
  return (
    <header className="topbar">
      <a className="logo-pill" href="#top" aria-label="AirBridge, back to top" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
        <img src={logoMark} alt="" className="logo-mark" width="63" height="30" /><img src={logoWordmark} alt="AirBridge" className="logo-word" width="93" height="20" />
      </a>
      <nav className="nav-pills" aria-label="Sections">
        {SECTIONS.map((s) => (
          <a key={s.id} href={`#${s.id}`} onClick={go(s.id)} className={active === s.id ? "on" : ""}
            aria-current={active === s.id ? "true" : undefined}>{s.label}</a>
        ))}
      </nav>
      <div className="topbar-actions">
        <button type="button" className="howto-btn" onClick={onHelp}><HelpIcon width={18} height={18} /><span>How to use</span></button>
        <button type="button" className="icon-btn" onClick={onIris} aria-label="Ask IRIS, the plan explainer" title="Ask IRIS"><IrisIcon /></button>
        <button type="button" className="icon-btn" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} aria-label="Back to top" title="Back to top"><ArrowUpIcon /></button>
      </div>
    </header>
  );
}
