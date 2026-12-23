import { RISK_LABELS, cityName, riskLabel, fmt } from "../api.js";

export default function WeatherPanel({ rows, weather, scenario, active }) {
  const relief = scenario.airfields.filter((a) => a.role === "relief");
  return (
    <div className="weather">
      <div className="wx-tradeoff">
        {!rows ? <p className="muted">Comparing all three flight safety levels. This takes about 30 seconds…</p> : (
          <>
            <div className="wx-chart">
              <p className="kpi-label">Aid delivered in 48 hours</p>
              {rows.map((r) => (
                <div key={r.risk} className={`wx-row ${r.risk === active ? "on" : ""}`}>
                  <span className="wx-name">{RISK_LABELS[r.risk] || r.label}</span>
                  <span className="price-track"><span className="wx-bar" style={{ width: `${(100 * r.delivered_t) / Math.max(...rows.map((x) => x.delivered_t))}%` }} /></span>
                  <span className="price-num">{fmt(r.delivered_t)} t</span>
                </div>
              ))}
            </div>
            <div className="wx-chart">
              <p className="kpi-label">Distance flown in rough weather (score 0.4+)</p>
              {rows.map((r) => (
                <div key={r.risk} className={`wx-row ${r.risk === active ? "on" : ""}`}>
                  <span className="wx-name">{RISK_LABELS[r.risk] || r.label}</span>
                  <span className="price-track"><span className="wx-bar risk" style={{ width: `${(100 * r.risky_km) / Math.max(1, ...rows.map((x) => x.risky_km))}%` }} /></span>
                  <span className="price-num">{fmt(r.risky_km)} km</span>
                </div>
              ))}
            </div>
            <p className="small muted wx-note">
              Switching from “{RISK_LABELS.off}” to “{RISK_LABELS.cautious}” trades {fmt(rows[0].delivered_t - rows[2].delivered_t)} t of aid
              (including {fmt(rows[0].medical_t - rows[2].medical_t)} t of medical supplies) to avoid {fmt(rows[0].risky_km - rows[2].risky_km)} km of rough-weather flying.
              {rows[1].delivered_t === rows[2].delivered_t && rows[1].risky_km === rows[2].risky_km &&
                <> Today “{RISK_LABELS.balanced}” and “{RISK_LABELS.cautious}” give the same plan: the airfields and legs above the stricter limits are already above the Balanced ones too (see the table), so tightening the level removes nothing more.</>}
            </p>
          </>
        )}
      </div>
      <div className="wx-fields">
        <p className="kpi-label">Current weather at relief airfields</p>
        <table className="lab-table">
          <thead><tr><th>Airfield</th><th>Weather</th><th>Main cause</th><th>Balanced</th><th>Safety first</th></tr></thead>
          <tbody>
            {relief.map((a) => {
              const f = weather?.fields[a.id] || { risk: 0, cause: "" };
              const ok = (mode) => f.risk <= scenario.risk_modes.find((m) => m.id === mode).field_limit;
              return (
                <tr key={a.id}>
                  <td>{cityName(a)}</td>
                  <td><span className="risk-dot" style={{ opacity: 0.25 + 0.75 * f.risk }} />{riskLabel(f.risk)} ({f.risk.toFixed(2)})</td>
                  <td>{f.risk > 0.05 ? f.cause : "calm"}</td>
                  <td>{ok("balanced") ? "open" : "skipped"}</td>
                  <td>{ok("cautious") ? "open" : "skipped"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="small muted">Source: {weather?.source}. Weather score combines storm energy, high-altitude wind, surface gusts, and visibility from 0 (calm) to 1 (severe).</p>
      </div>
    </div>
  );
}
