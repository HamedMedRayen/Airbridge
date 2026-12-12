import { fmt } from "../api.js";
import InfoTip from "./InfoTip.jsx";

const ROWS = [
  { key: "delivered_t", label: "Aid delivered (48 h)", unit: "t" },
  { key: "medical_t", label: "Medical aid", unit: "t" },
  { key: "delivered_day1_t", label: "Delivered on Day 1", unit: "t" },
  { key: "score", label: "Priority score", unit: "" },
  { key: "sorties", label: "Round-trip flights", unit: "", neutral: true },
  { key: "fuel_per_t", label: "Fuel per tonne", unit: "t", digits: 2, lowerIsBetter: true },
];

export default function RuleComparison({ plan, versus }) {
  if (!versus) return <p className="muted">Running the manual rule on the same scenario…</p>;
  if (versus.error) return <p className="error">The manual rule comparison could not be computed for this plan.</p>;
  const a = { ...plan.metrics, fuel_per_t: plan.metrics.fuel_t / Math.max(plan.metrics.delivered_t, 1) };
  const r = versus.rule.metrics;
  const b = { ...r, fuel_per_t: r.fuel_t / Math.max(r.delivered_t, 1) };
  const g = versus.gain;
  const verdict = g.score_pct >= 3 ? "clearly better" : g.score_pct > 0.2 ? "slightly better" : "about the same";

  return (
    <div className="versus">
      <div className="versus-summary">
        <p className="versus-figure">{g.delivered_t > 0 ? "+" : g.delivered_t < 0 ? "−" : ""}{fmt(Math.abs(g.delivered_t))} t</p>
        <p>
          The smart plan is <strong>{verdict}</strong> than a simple manual rule here: {g.score_pct > 0 ? "+" : ""}{fmt(g.score_pct, 1)}% on priority score,
          {" "}{g.delivered_t === 0 ? "the same total tonnage" : g.delivered_t > 0 ? `${fmt(g.delivered_t)} t more aid delivered` : `${fmt(-g.delivered_t)} t less total tonnage`} and
          {" "}{g.medical_t === 0 ? "the same medical supplies" : g.medical_t > 0 ? `${fmt(g.medical_t)} t more medical supplies` : `${fmt(-g.medical_t)} t less medical supplies`}.
        </p>
        <p className="small muted">
          {plan.events.length ? "Both continue from the same flights already underway before the problem." : "Both plan the full 48 hours."}
          {" "}Priority score weights urgent cargo and hardest-hit airfields higher, with Day-1 deliveries valued more than Day-2 deliveries.
        </p>
      </div>
      <table className="lab-table versus-table">
        <thead><tr><th></th><th>Smart plan</th><th>Manual rule</th><th>Difference</th></tr></thead>
        <tbody>
          {ROWS.map((row) => {
            const d = a[row.key] - b[row.key];
            const better = row.neutral || Math.abs(d) < 1e-6 ? "same" : (row.lowerIsBetter ? d < 0 : d > 0) ? "up" : "down";
            return (
              <tr key={row.key}>
                <td>{row.label}{row.key === "score" && <> <InfoTip term="priority" label="priority score" /></>}</td>
                <td><strong>{fmt(a[row.key], row.digits || 0)}</strong> {row.unit}</td>
                <td>{fmt(b[row.key], row.digits || 0)} {row.unit}</td>
                <td className={`delta ${better}`}>{Math.abs(d) < 1e-6 ? "same" : `${d > 0 ? "+" : "−"}${fmt(Math.abs(d), row.digits || 0)} ${row.unit}`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
