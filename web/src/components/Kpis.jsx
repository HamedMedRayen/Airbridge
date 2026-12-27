import { CARGO_NAMES, RISK_LABELS, fieldNames, riskLabel, fmt } from "../api.js";
import RouteNotes from "./RouteNotes.jsx";
import Delta from "./Delta.jsx";
import InfoTip from "./InfoTip.jsx";
import Roll from "./Roll.jsx";

// The same figure for the three safety levels on a normal day, so it is clear what changing the level does — and why
// it sometimes does nothing (two levels can close exactly the same airfields and legs on a given day).
function ByLevel({ rows, field, unit = "", digits = 0, active }) {
  if (!rows?.length) return null;
  const same = rows.find((r) => r.risk === "balanced")?.[field] === rows.find((r) => r.risk === "cautious")?.[field];
  return (
    <span className="by-level small muted">
      Normal day: {rows.map((r, i) => (
        <span key={r.risk} className={r.risk === active ? "on" : ""}>{i ? " · " : ""}{RISK_LABELS[r.risk]} {fmt(r[field], digits)}{unit}</span>
      ))}
      {same && <> (Balanced and Safety first are equal today: the weather closes the same airfields and legs under both)</>}
    </span>
  );
}

// Where the worst weather of the plan is met: at an airfield (gusts, fog) or en route (storms, jet-stream turbulence).
function worstWhere(plan, names) {
  const worst = [...plan.sorties].sort((a, b) => b.max_risk - a.max_risk)[0];
  if (!worst || worst.max_risk < 0.05) return "";
  const at = [worst.dest, worst.refuel_at].filter(Boolean).find((f) => Math.abs((plan.weather_fields?.[f]?.risk ?? -1) - worst.max_risk) < 0.006);
  return at ? ` · at ${names[at] || at} airfield (${plan.weather_fields[at].cause})` : ` · en route to ${names[worst.dest] || worst.dest}`;
}

export default function Kpis({ plan, baseline, scenario, riskCost }) {
  const m = plan.metrics, b = baseline.metrics;
  const isBase = plan.id === baseline.id;
  const names = fieldNames(scenario);
  const byField = {};
  for (const n of m.by_need) (byField[n.airfield] ??= []).push(n);

  return (
    <div className="kpis">
      <div className="kpi-main">
        <p className="kpi-label">Mission performance</p>
        <p className="kpi-figure"><Roll value={`${fmt(m.coverage_pct, 0)}%`} /><small>{fmt(m.delivered_t)} / {fmt(m.needed_t)} t</small></p>
        <div className="delivery-track" title="Aid delivered in 48 hours"><div style={{width: m.coverage_pct + "%"}} /></div>
        {!isBase && <Delta now={m.delivered_t} base={b.delivered_t} />}
      </div>
      <dl className="kpi-grid">
        <div><dt>Medical aid</dt><dd><Roll value={`${fmt(m.medical_t)} / ${fmt(m.medical_needed_t)} t`} delay={60} /></dd>{!isBase && <Delta now={m.medical_t} base={b.medical_t} />}</div>
        <div><dt>Delivered on Day 1</dt><dd><Roll value={`${fmt(m.delivered_day1_t)} t`} delay={120} /></dd>{!isBase && <Delta now={m.delivered_day1_t} base={b.delivered_day1_t} />}</div>
        <div><dt>Round-trip flights <InfoTip term="sortie" label="a round-trip flight (sortie)" /></dt><dd><Roll value={String(m.sorties)} delay={180} /></dd>{!isBase && <Delta now={m.sorties} base={b.sorties} unit="" />}</div>
        <div><dt>Fuel per tonne</dt><dd><Roll value={`${fmt(m.fuel_t / Math.max(m.delivered_t, 1), 2)} t`} delay={300} /></dd>
          {!isBase && <Delta now={m.fuel_t / Math.max(m.delivered_t, 1)} base={b.fuel_t / Math.max(b.delivered_t, 1)} digits={2} invert />}</div>
      </dl>
      <details className="exposure">
        <summary>
          <strong className={m.max_risk >= 0.7 ? "warning" : ""}>{riskLabel(m.max_risk)} · Weather exposure</strong>
          <span>{fmt(m.risky_km)} km in rough weather across {m.risky_sorties} of {m.sorties} flights</span>
        </summary>
        <dl className="kpi-grid">
        <div><dt>Flown in rough weather <InfoTip term="rough" label="flown in rough weather" /></dt><dd><Roll value={`${fmt(m.risky_km)} km`} delay={240} /></dd>
          {!isBase ? <Delta now={m.risky_km} base={b.risky_km} unit="km" invert />
            : <span className="delta same">{m.risky_km === 0 ? "no leg with weather score 0.40 or more" : `on ${m.risky_sorties} of ${m.sorties} flights`}</span>}
          <ByLevel rows={riskCost} field="risky_km" unit=" km" active={plan.risk} /></div>
        <div><dt>Worst weather <InfoTip term="worst" label="worst weather" /></dt><dd><Roll value={riskLabel(m.max_risk)} delay={270} /></dd>
          <span className="delta same">score {m.max_risk.toFixed(2)} of 1.00{worstWhere(plan, names)}</span>
          <ByLevel rows={riskCost} field="max_risk" digits={2} active={plan.risk} /></div>
        </dl>
      </details>
      <div className="coverage">
        <p className="kpi-label">Aid delivered by airfield</p>
        {Object.entries(byField).map(([id, rows]) => {
          const short = rows.reduce((s, r) => s + (r.needed - r.delivered), 0);
          return (
            <div className="cov-field" key={id}>
              <div className="cov-head">
                <span className="cov-name">{names[id]}</span>
                <span className={`cov-tag ${short > 0 ? "short" : ""}`}>{short > 0 ? `${fmt(short)} t short` : "All met"}</span>
              </div>
              <div className="cov-bars">
                {rows.map((n) => (
                  <div className="cov-bar" key={n.cargo} title={`${CARGO_NAMES[n.cargo]}: ${n.delivered} of ${n.needed} t`}>
                    <span className="cov-cargo">{CARGO_NAMES[n.cargo].split(" ")[0]}</span>
                    <span className="cov-track"><span className="cov-fill" style={{ width: `${(100 * n.delivered) / n.needed}%` }} /></span>
                    <span className="cov-num">{n.delivered}/{n.needed} t</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <RouteNotes plan={plan} scenario={scenario} />
      <p className="solver-note">Plan quality <InfoTip term="quality" label="plan quality" />: {plan.solver.status === "optimal" ? "best possible solution found" : `within ${plan.solver.gap_pct}% of theoretical best`} ({plan.solver.seconds} s)</p>
    </div>
  );
}
