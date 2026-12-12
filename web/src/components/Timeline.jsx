import { useState } from "react";
import { TAIL_COLORS, CARGO_NAMES, fieldNames, clock, clockLong, fmt } from "../api.js";
import InfoTip from "./InfoTip.jsx";

const HOURS = 48;

export default function Timeline({ plan, scenario, nowHours, hasEvents }) {
  const [hover, setHover] = useState(null);
  const tails = scenario.aircraft.map((a) => a.tail).sort();
  const names = fieldNames(scenario);
  const duty = scenario.meta.duty_hours;
  const x = (h) => `${(h / HOURS) * 100}%`;
  const w = (h) => `${(h / HOURS) * 100}%`;
  const down = plan.events.includes("atlas02_down") ? "ATLAS-02" : null;

  return (
    <div className="timeline" onMouseLeave={() => setHover(null)}>
      <div className="tl-scale" aria-hidden="true">
        {[0, 6, 12, 18, 24, 30, 36, 42, 48].map((h) => (
          <span key={h} style={{ left: x(h) }}>{h === 48 ? "48 h" : clock(h).slice(3) === "00:00" ? `Day ${h / 24 + 1}` : clock(h).slice(3)}</span>
        ))}
      </div>
      {tails.map((tail) => {
        const sorties = plan.sorties.filter((s) => s.tail === tail);
        return (
          <div className="tl-row" key={tail}>
            <div className="tl-name"><i style={{ background: TAIL_COLORS[tail] }} />{tail}
              <small>{scenario.aircraft.find((a) => a.tail === tail).type}</small></div>
            <div className="tl-track">
              {[0, 24].map((d) => <div key={d} className="tl-duty" style={{ left: x(d), width: w(duty) }} />)}
              {hasEvents && <div className="tl-now" style={{ left: x(nowHours) }} />}
              {tail === down && (() => {
                const from = Math.max(nowHours, ...sorties.filter((s) => s.frozen).map((s) => s.end_h));
                return <div className="tl-down" style={{ left: x(from), width: w(HOURS - from) }}>Grounded from {clockLong(from)}</div>;
              })()}
              {sorties.map((s) => (
                <button key={s.id} type="button"
                  className={`tl-bar ${s.frozen ? "flown" : ""}`}
                  style={{ left: x(s.start_h), width: w(s.end_h - s.start_h), "--c": TAIL_COLORS[tail] }}
                  onMouseEnter={() => setHover(s)} onFocus={() => setHover(s)}
                  aria-label={`Flight ${s.id} ${tail} to ${names[s.dest] || s.dest}, ${s.tonnes} tonnes`}>
                  <span>{names[s.dest] || s.dest}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <div className="tl-foot">
        <span><i className="key-duty" />Crew duty hours ({duty} h/day) <InfoTip term="duty" label="crew duty hours" /></span>
        {hasEvents && <span><i className="key-now" />Problem starts ({clockLong(nowHours)})</span>}
        {hasEvents && <span><i className="key-flown" />Already flown (kept as is)</span>}
      </div>
      <div className="tl-detail" aria-live="polite">
        {hover ? (
          <>
            <strong>Flight {hover.id} · {hover.tail} → {names[hover.dest] || hover.dest} ({hover.dest}){hover.frozen ? " · already flown" : ""}</strong>
            <span>Loads {clockLong(hover.start_h)} → Takes off {clock(hover.takeoff_h)} → Lands {clock(hover.arrive_h)} → Back {clock(hover.end_h)}</span>
            <span>{Object.entries(hover.loads).filter(([, t]) => t).map(([c, t]) => `${t} t ${CARGO_NAMES[c].toLowerCase()}`).join(", ")} (max {hover.payload_t} t at this distance)</span>
            <span>{fmt(hover.distance_km)} km flown · {fmt(hover.fuel_t, 1)} t fuel{hover.refuel_at ? ` · refuels at ${names[hover.refuel_at] || hover.refuel_at}` : ""}</span>
          </>
        ) : <span className="muted">Hover or tap any flight bar to see exact times and cargo loaded.</span>}
      </div>
    </div>
  );
}
