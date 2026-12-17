import { CARGO_NAMES, fieldNames, riskLabel, fmt } from "../api.js";
import Delta from "./Delta.jsx";
import InfoTip from "./InfoTip.jsx";
import Roll from "./Roll.jsx";

export default function Kpis({ plan, baseline, scenario }) {
  const m = plan.metrics, b = baseline.metrics;
  const isBase = plan.id === baseline.id;
  const names = fieldNames(scenario);
  const byField = {};
  for (const n of m.by_need) (byField[n.airfield] ??= []).push(n);

  return (
    <div className="kpis">
      <div className="kpi-main">
        <p className="kpi-label">Aid delivered in 48 hours</p>
        <p className="kpi-figure"><Roll value={`${fmt(m.coverage_pct, 0)}%`} /><small> ({fmt(m.delivered_t)} / {fmt(m.needed_t)} t)</small></p>
        {!isBase && <Delta now={m.delivered_t} base={b.delivered_t} />}
      </div>
      <dl className="kpi-grid">
        <div><dt>Medical aid</dt><dd><Roll value={`${fmt(m.medical_t)} / ${fmt(m.medical_needed_t)} t`} delay={60} /></dd>{!isBase && <Delta now={m.medical_t} base={b.medical_t} />}</div>
        <div><dt>Delivered on Day 1</dt><dd><Roll value={`${fmt(m.delivered_day1_t)} t`} delay={120} /></dd>{!isBase && <Delta now={m.delivered_day1_t} base={b.delivered_day1_t} />}</div>
        <div><dt>Round-trip flights <InfoTip term="sortie" label="a round-trip flight (sortie)" /></dt><dd><Roll value={String(m.sorties)} delay={180} /></dd>{!isBase && <Delta now={m.sorties} base={b.sorties} unit="" />}</div>
        <div><dt>Flown in rough weather</dt><dd><Roll value={`${fmt(m.risky_km)} km`} delay={240} /></dd>{!isBase && <Delta now={m.risky_km} base={b.risky_km} unit="km" invert />}</div>
        <div><dt>Worst weather</dt><dd>{riskLabel(m.max_risk)}</dd><span className="delta same">score {m.max_risk.toFixed(2)} of 1.00</span></div>
        <div><dt>Fuel per tonne</dt><dd><Roll value={`${fmt(m.fuel_t / Math.max(m.delivered_t, 1), 2)} t`} delay={300} /></dd>
          {!isBase && <Delta now={m.fuel_t / Math.max(m.delivered_t, 1)} base={b.fuel_t / Math.max(b.delivered_t, 1)} digits={2} invert />}</div>
      </dl>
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
      <p className="solver-note">Plan quality <InfoTip term="quality" label="plan quality" />: {plan.solver.status === "optimal" ? "best possible solution found" : `within ${plan.solver.gap_pct}% of theoretical best`} ({plan.solver.seconds} s)</p>
    </div>
  );
}
