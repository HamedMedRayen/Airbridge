import { useEffect, useRef, useState } from "react";
import { fmt } from "../api.js";
import Delta from "./Delta.jsx";
import InfoTip from "./InfoTip.jsx";

// Set in vite.config.js: true when web/public/images/hero.jpg exists (checked at dev-server start / build).
const HAS_PHOTO = typeof __HERO_IMAGE__ !== "undefined" && __HERO_IMAGE__;

function usePrefersReducedMotion() {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setReduced(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return reduced;
}

const ROUTE = "M-60 130 C 300 30, 700 150, 1000 105 S 1350 25, 1500 70";
const TRAILS = [[0.22, 0.12], [0.12, 0.22], [0.05, 0.45]]; // [length as share of the path, opacity]
const LOOP = "10s";

// One small aircraft gliding along a dashed curve with a fading trail. Pure SVG (SMIL), transform-only,
// absolutely positioned (no layout shift), paused while the hero is off screen, static when reduced motion is on.
function HeroFlight() {
  const reduced = usePrefersReducedMotion();
  const svg = useRef(null);
  useEffect(() => {
    const el = svg.current;
    if (!el || reduced || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => { e.isIntersecting ? el.unpauseAnimations?.() : el.pauseAnimations?.(); });
    io.observe(el);
    return () => io.disconnect();
  }, [reduced]);
  const STILL = 0.62;
  const fade = reduced ? null : <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.06;0.9;1" dur={LOOP} repeatCount="indefinite" />;

  return (
    <svg ref={svg} className="hero-flight" viewBox="0 0 1440 560" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <path d={ROUTE} className="flight-path" />
      <g className="flight-trail">
        {fade}
        {TRAILS.map(([len, op]) => (
          <path key={len} d={ROUTE} pathLength="1" strokeDasharray={`${len} 2`} strokeOpacity={op}
            strokeDashoffset={reduced ? len - STILL : len}>
            {!reduced && <animate attributeName="stroke-dashoffset" from={len} to={len - 1} dur={LOOP} repeatCount="indefinite" />}
          </path>
        ))}
      </g>
      <g className="flight-plane">
        {fade}
        <path d="M22 0 15 -2.4H5L-4 -17h-5.5l4 14.6h-8.5L-18 -8h-3.4l2 8-2 8h3.4l4-5.6h8.5L-9.5 17H-4L5 2.4h10z" />
        {reduced
          ? <animateMotion dur="1s" keyPoints={`${STILL};${STILL}`} keyTimes="0;1" calcMode="linear" rotate="auto" fill="freeze"><mpath href="#hero-route" /></animateMotion>
          : <animateMotion dur={LOOP} repeatCount="indefinite" rotate="auto"><mpath href="#hero-route" /></animateMotion>}
      </g>
      <path id="hero-route" d={ROUTE} fill="none" stroke="none" />
    </svg>
  );
}

function Tile({ label, value, children, tip }) {
  return (
    <div className="hero-tile">
      <p className="hero-tile-value">{value}</p>
      <p className="hero-tile-label">{label}{tip}</p>
      <div className="hero-tile-change">{children}</div>
    </div>
  );
}

export default function HeroOverview({ scenario, plan, baseline, status, busy, schedule, setSchedule, ruleReady, onStart }) {
  const needed = scenario ? scenario.needs.reduce((s, n) => s + n.tonnes, 0) : null;
  const relief = scenario ? new Set(scenario.needs.map((n) => n.airfield)).size : null;
  const m = plan?.metrics, b = baseline?.metrics;
  const isBase = plan && baseline && plan.id === baseline.id;
  const normal = <span className="delta same">normal day (reference)</span>;

  return (
    <section className={`hero ${HAS_PHOTO ? "has-photo" : ""}`} id="top" aria-labelledby="hero-title"
      style={HAS_PHOTO ? { backgroundImage: "var(--hero-shade), url(/images/hero.jpg)" } : undefined}>
      <HeroFlight />
      <div className="hero-inner">
        <div className="hero-copy">
          <p className="kicker">Exercise Phoenix Bridge · earthquake relief in southern Greece</p>
          <div className="hero-title-row">
            <h1 id="hero-title">Mission Overview</h1>
            <div className="segmented hero-seg" role="radiogroup" aria-label="Flight schedule shows">
              {[["optimizer", "Smart plan"], ["rule", "Manual rule"]].map(([id, label]) => (
                <label key={id} className={schedule === id ? "on" : ""}>
                  <input type="radio" name="hero-schedule" checked={schedule === id} onChange={() => setSchedule(id)}
                    disabled={id === "rule" && !ruleReady} />{label}
                </label>
              ))}
            </div>
          </div>
          <p className="hero-headline">Getting relief to where it’s needed, even when things go wrong.</p>
          <p className="hero-need">
            {needed === null ? "Connecting to the planning engine…" :
              <><strong>{fmt(needed)} t</strong> of medical supplies, water and shelter needed in the next 48 h, across {relief} damaged airfields.</>}
          </p>
          <p className="hero-live" aria-live="polite">
            <span className={`live-dot ${busy === "plan" ? "busy" : ""}`} aria-hidden="true" />
            {busy === "plan" ? "Updating the plan…" : plan ? <>Live plan: {status} · {m.sorties} round-trip flights</> : "Building the first plan…"}
          </p>
          <button type="button" className="primary hero-cta" onClick={onStart}>Start planning</button>
        </div>

        <div className="hero-tiles" aria-label="Key results of the current plan">
          <Tile label="Aid delivered in 48 h" value={m ? `${fmt(m.coverage_pct, 0)}%` : "–"}>
            {m && (isBase ? normal : <Delta now={m.delivered_t} base={b.delivered_t} />)}
          </Tile>
          <Tile label="Medical aid" value={m ? `${fmt(m.medical_t)} / ${fmt(m.medical_needed_t)} t` : "–"}>
            {m && (isBase ? normal : <Delta now={m.medical_t} base={b.medical_t} />)}
          </Tile>
          <Tile label="Delivered on Day 1" value={m ? `${fmt(m.delivered_day1_t)} t` : "–"}>
            {m && (isBase ? normal : <Delta now={m.delivered_day1_t} base={b.delivered_day1_t} />)}
          </Tile>
          <Tile label="Plan quality" tip={<InfoTip term="quality" label="plan quality" />}
            value={plan ? (plan.solver.status === "optimal" ? "Best" : `≤ ${plan.solver.gap_pct}%`) : "–"}>
            {plan && <span className="delta same">{plan.solver.status === "optimal" ? "best possible solution found" : "from the theoretical best"} ({plan.solver.seconds} s)</span>}
          </Tile>
        </div>
      </div>
    </section>
  );
}
