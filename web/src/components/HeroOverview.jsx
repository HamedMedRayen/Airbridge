import { fmt } from "../api.js";
import Delta from "./Delta.jsx";
import InfoTip from "./InfoTip.jsx";
import HeroRadar from "./HeroRadar.jsx";
import { HeroScenes } from "./PageBanner.jsx";
import Roll from "./Roll.jsx";

// The backdrop is the earthquake-to-airlift crossfade (PageBanner.jsx). The older flight video (HeroBackdrop.jsx)
// and the drawn plane are no longer shown, so the page has a single hero with a single aircraft.

// The value rolls like a departure board when it changes; screen readers only get the final value.
function Tile({ label, value, children, tip, index }) {
  return (
    <div className="hero-tile">
      <p className="hero-tile-value"><Roll value={value} delay={index * 80} /></p>
      <p className="hero-tile-label">{label}{tip}</p>
      <div className="hero-tile-change">{children}</div>
    </div>
  );
}

export default function HeroOverview({ scenario, map, plan, baseline, rulePlan, status, busy, schedule, setSchedule, ruleReady, onStart }) {
  const needed = scenario ? scenario.needs.reduce((s, n) => s + n.tonnes, 0) : null;
  const relief = scenario ? new Set(scenario.needs.map((n) => n.airfield)).size : null;
  // The toggle picks whose numbers the tiles show. The manual rule is compared with the smart plan on the same scenario.
  const showRule = schedule === "rule" && !!rulePlan && !!plan;
  const shown = showRule ? rulePlan : plan;
  const m = shown?.metrics, b = showRule ? plan.metrics : baseline?.metrics;
  const isBase = !showRule && plan && baseline && plan.id === baseline.id;
  const label = showRule ? "smart plan" : "normal day";
  const normal = <span className="delta same">normal day (reference)</span>;
  const change = (now, base) => (isBase ? normal : <Delta now={now} base={base} label={label} />);

  return (
    <section className="hero has-scenes" id="top" aria-labelledby="hero-title">
      <HeroScenes />
      {map && scenario && <HeroRadar map={map} scenario={scenario} plan={shown} />}
      <div className="hero-inner">
        <div className="hero-copy">
          <p className="kicker ab-kicker">Exercise Phoenix Bridge · earthquake relief in southern Greece</p>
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
            {busy === "plan" ? "Updating the plan…" : plan ? <>{showRule ? "Manual rule" : "Live plan"}: {status} · {m.sorties} round-trip flights</> : "Building the first plan…"}
          </p>
          {showRule && (
            <p className="hero-need small">
              Showing the manual rule (next free aircraft to the most urgent need) on the same scenario. Changes are against the smart plan:
              {" "}{plan.metrics.score === rulePlan.metrics.score && plan.metrics.delivered_t === rulePlan.metrics.delivered_t
                ? "here both reach the same result, because so few flights are possible that there is nothing left to optimise."
                : `the smart plan scores ${fmt(plan.metrics.score - rulePlan.metrics.score)} priority points more.`}
            </p>
          )}
          <button type="button" className="primary hero-cta" onClick={onStart}>Start planning</button>
        </div>

        <div className="hero-tiles" aria-label="Key results of the current plan">
          <Tile index={0} label="Aid delivered in 48 h" value={m ? `${fmt(m.coverage_pct, 0)}%` : "–"}>
            {m && change(m.delivered_t, b.delivered_t)}
          </Tile>
          <Tile index={1} label="Medical aid" value={m ? `${fmt(m.medical_t)} / ${fmt(m.medical_needed_t)} t` : "–"}>
            {m && change(m.medical_t, b.medical_t)}
          </Tile>
          <Tile index={2} label="Delivered on Day 1" value={m ? `${fmt(m.delivered_day1_t)} t` : "–"}>
            {m && change(m.delivered_day1_t, b.delivered_day1_t)}
          </Tile>
          {showRule ? (
            <Tile index={3} label="Priority score" tip={<InfoTip term="priority" label="priority score" />} value={fmt(m.score)}>
              <Delta now={m.score} base={b.score} unit="pts" label="smart plan" />
            </Tile>
          ) : (
            <Tile index={3} label="Plan quality" tip={<InfoTip term="quality" label="plan quality" />}
              value={plan ? (plan.solver.status === "optimal" ? "Best" : `≤ ${plan.solver.gap_pct}%`) : "–"}>
              {plan && <span className="delta same">{plan.solver.status === "optimal" ? "best possible solution found" : "from the theoretical best"} ({plan.solver.seconds} s)</span>}
            </Tile>
          )}
        </div>
      </div>
    </section>
  );
}
