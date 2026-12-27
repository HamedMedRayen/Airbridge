import { useEffect, useState } from "react";
import { HelpIcon, IrisIcon, MoonIcon, SunIcon } from "./icons.jsx";
import logoMark from "../assets/logo-mark.png";
import logoWordmark from "../assets/logo-wordmark.png";

// The app is a set of full-screen views, one at a time, instead of one long scrolling page.
// Each view has a URL (#mission, #schedule…), so the back button, reloads and shared links work.
export const VIEWS = [
  { id: "overview", label: "Overview" },
  { id: "mission", label: "Mission" },
  { id: "schedule", label: "Schedule" },
  { id: "impact", label: "Impact" },
  { id: "lab", label: "Lab" },
  { id: "validation", label: "Validation" },
  { id: "advisors", label: "Advisors" },
  { id: "graph", label: "Graph" },
];
const IDS = new Set(VIEWS.map((v) => v.id));
const fromHash = () => {
  const h = typeof location !== "undefined" ? location.hash.slice(1) : "";
  return IDS.has(h) ? h : "overview";
};

export function goTo(id) {
  if (location.hash.slice(1) !== id) location.hash = id;
  window.scrollTo({ top: 0 });
}

export function useView() {
  const [view, setView] = useState(fromHash);
  useEffect(() => {
    const on = () => { setView(fromHash()); window.scrollTo({ top: 0 }); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return view;
}

// Light or dark. index.html applies the saved choice (or the system's) before the first paint; this keeps it in step.
const THEME_KEY = "airbridge-theme";
function useTheme() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme === "light" ? "light" : "dark");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* private mode: the choice just isn't remembered */ }
  }, [theme]);
  return [theme, () => setTheme((t) => (t === "light" ? "dark" : "light"))];
}

export default function TopBar({ view, onHelp, onIris }) {
  const [theme, toggleTheme] = useTheme();
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setExpanded(false), [view]);
  const link = (v) => (
    <a key={v.id} href={`#${v.id}`} className={view === v.id ? "on" : ""}
      aria-current={view === v.id ? "page" : undefined} onClick={() => setExpanded(false)}>{v.label}</a>
  );
  const secondary = VIEWS.slice(4);
  const next = theme === "light" ? "dark" : "light";
  return (
    <header className="topbar ab-topbar">
      <a className="logo-pill" href="#overview" aria-label="AirBridge, mission overview">
        <img src={logoMark} alt="" className="logo-mark" width="63" height="30" /><img src={logoWordmark} alt="AirBridge" className="logo-word" width="93" height="20" />
      </a>
      <nav className="nav-pills" aria-label="Sections">
        {VIEWS.slice(0, 4).map(link)}
        <div className="analysis-nav" onBlur={e => {
          if (!e.currentTarget.contains(e.relatedTarget)) setExpanded(false);
        }} onKeyDown={e => {
          if (e.key === "Escape") {
            setExpanded(false);
            e.currentTarget.querySelector("button").focus();
          }
        }}>
          <button type="button" className={secondary.some(v => v.id === view) ? "on" : ""}
            aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            Analysis <svg width="12" height="8" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
          </button>
          {expanded && <div className="analysis-links">{secondary.map(link)}</div>}
        </div>
      </nav>
      <div className="topbar-actions">
        <button type="button" className="howto-btn" aria-label="How to use" title="How to use" onClick={onHelp}><HelpIcon width={18} height={18} /><span>How to use</span></button>
        <button type="button" className="icon-btn" onClick={toggleTheme} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
          {theme === "light" ? <MoonIcon /> : <SunIcon />}
        </button>
        <button type="button" className="ask" onClick={onIris} aria-label="Ask IRIS" aria-haspopup="dialog" aria-controls="iris-panel"><IrisIcon /><span>Ask IRIS</span></button>
      </div>
    </header>
  );
}
