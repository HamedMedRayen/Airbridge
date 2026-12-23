import { useEffect, useState } from "react";
import { ArrowUpIcon, HelpIcon, IrisIcon, MoonIcon, SunIcon } from "./icons.jsx";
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
  const next = theme === "light" ? "dark" : "light";
  return (
    <header className="topbar ab-topbar">
      <a className="logo-pill" href="#overview" aria-label="AirBridge, mission overview">
        <img src={logoMark} alt="" className="logo-mark" width="63" height="30" /><img src={logoWordmark} alt="AirBridge" className="logo-word" width="93" height="20" />
      </a>
      <nav className="nav-pills" aria-label="Sections">
        {VIEWS.map((v) => (
          <a key={v.id} href={`#${v.id}`} className={view === v.id ? "on" : ""} aria-current={view === v.id ? "page" : undefined}>{v.label}</a>
        ))}
      </nav>
      <div className="topbar-actions">
        <button type="button" className="howto-btn" onClick={onHelp}><HelpIcon width={18} height={18} /><span>How to use</span></button>
        <button type="button" className="icon-btn" onClick={toggleTheme} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
          {theme === "light" ? <MoonIcon /> : <SunIcon />}
        </button>
        <button type="button" className="icon-btn" onClick={onIris} aria-label="Ask IRIS, the plan explainer" title="Ask IRIS"><IrisIcon /></button>
        <button type="button" className="icon-btn" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} aria-label="Back to top" title="Back to top"><ArrowUpIcon /></button>
      </div>
    </header>
  );
}
