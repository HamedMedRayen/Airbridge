import { fmt } from "../api.js";

export default function PriceChart({ rows, onCompute, hasSelection, busy }) {
  if (!rows) {
    return (
      <div className="price">
        <p className="muted">
          {hasSelection
            ? "See how much aid each selected problem costs on its own versus all together."
            : "Select at least one problem in the left panel, then click “Compare cost of each problem”."}
        </p>
        {hasSelection && onCompute && (
          <div>
            <button type="button" className="primary" onClick={onCompute} disabled={busy}>
              {busy ? "Comparing…" : "Compare cost of selected problems"}
            </button>
          </div>
        )}
      </div>
    );
  }
  const max = Math.max(...rows.map((r) => r.delivered_lost_t), 1);
  const singles = rows.filter((r) => r.events.length === 1);
  const together = rows.find((r) => r.events.length > 1);
  const sum = singles.reduce((s, r) => s + r.delivered_lost_t, 0);
  return (
    <div className="price">
      {rows.map((r) => (
        <div key={r.events.join()} className={`price-row ${r.events.length > 1 ? "together" : ""}`}>
          <span className="price-name">{r.title}</span>
          <span className="price-track"><span className="price-bar" style={{ width: `${(100 * Math.max(r.delivered_lost_t, 0)) / max}%` }} /></span>
          <span className="price-num">{r.delivered_lost_t > 0 ? "−" : r.delivered_lost_t < 0 ? "+" : ""}{fmt(Math.abs(r.delivered_lost_t))} t</span>
          <span className="price-sub">{r.score_lost_pct > 0 ? `−${fmt(r.score_lost_pct, 1)}` : `+${fmt(-r.score_lost_pct, 1)}`}% priority score</span>
        </div>
      ))}
      {together && (
        <p className="small price-note">
          Separately the disruptions cost {fmt(sum)} t; together they cost {fmt(together.delivered_lost_t)} t.
          {together.delivered_lost_t < sum ? " They overlap: some block the same flights, so their costs do not simply add up." :
            together.delivered_lost_t > sum ? " Together they hurt more than the sum: one removes the workaround for another." : " Here they add up exactly."}
        </p>
      )}
    </div>
  );
}
