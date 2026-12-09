import Airlifter from "./Airlifter.jsx";
import { fmt } from "../api.js";

export default function Hero({ scenario, onJump }) {
  const needed = scenario ? scenario.needs.reduce((s, n) => s + n.tonnes, 0) : null;
  const relief = scenario ? new Set(scenario.needs.map((n) => n.airfield)).size : null;
  const go = (tab) => (e) => {
    if (!onJump) return;
    e.preventDefault();
    onJump(tab);
  };
  return (
    <header className="hero">
      <svg className="hero-ridges" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs>
          <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#24394a" /><stop offset=".6" stopColor="#3f5a6d" /><stop offset="1" stopColor="#6e8a9c" />
          </linearGradient>
          <linearGradient id="fog" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#c4d3dc" stopOpacity="0" /><stop offset="1" stopColor="#c4d3dc" stopOpacity=".35" />
          </linearGradient>
          <filter id="soft"><feGaussianBlur stdDeviation="18" /></filter>
        </defs>
        <rect width="1440" height="900" fill="url(#sky)" />
        <path d="M0 520 C90 500 140 430 230 445 S360 360 450 400 S600 470 690 410 S820 330 930 395 S1090 440 1180 405 S1330 380 1440 430 V900 H0Z" fill="#5b7787" opacity=".5" />
        <rect y="400" width="1440" height="230" fill="url(#fog)" filter="url(#soft)" />
        <path d="M0 640 C110 610 170 545 290 560 S430 520 520 585 S680 600 760 545 S900 510 1010 580 S1180 600 1260 560 S1390 560 1440 575 V900 H0Z" fill="#35505f" />
        <rect y="560" width="1440" height="190" fill="url(#fog)" filter="url(#soft)" />
        <path d="M0 760 C140 720 230 700 330 730 S520 770 620 730 S800 690 920 740 S1120 770 1220 735 S1380 715 1440 730 V900 H0Z" fill="#162a37" />
      </svg>

      <nav className="topnav" aria-label="Main">
        <a className="brand" href="#top">AirBridge</a>
        <div className="navlinks">
          <a href="#mission">Mission</a>
          <a href="#details" onClick={go("schedule")}>Schedule</a>
          <a href="#details" onClick={go("analysts")}>AI Brief</a>
          <a href="#details" onClick={go("impact")}>Weather &amp; Cost</a>
          <a href="#details" onClick={go("graph")}>Graph</a>
          <a href="#details" onClick={go("lab")}>Tech Lab</a>
        </div>
        <a className="burger" href="#mission" aria-label="Go to the dashboard"><span /><span /><span /></a>
      </nav>

      <div className="wordmark" aria-hidden="true">AirBridge</div>
      <Airlifter className="hero-aircraft" />

      <div className="hero-copy">
        <p className="kicker">Exercise Phoenix Bridge, earthquake relief in southern Greece</p>
        <h1>Every runway that still works, used to the last tonne</h1>
        <p className="lede">Plan relief sorties for a four-aircraft airlift wing, then see what each aftershock, storm or closed airspace costs and how the plan recovers.</p>
        <a className="cta" href="#mission">Open the mission</a>
      </div>

      <aside className="hero-card">
        <p className="hero-card-label">Needed in the next 48 h</p>
        <p className="hero-card-figure">{needed === null ? "–" : `${fmt(needed)} t`}</p>
        <p className="hero-card-text">of medical supplies, water and shelter, across {relief ?? "–"} damaged airfields.</p>
        <Airlifter className="hero-card-aircraft" />
      </aside>
    </header>
  );
}
