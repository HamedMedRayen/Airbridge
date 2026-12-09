import { useState } from "react";
import { api, cityName, riskLabel, fmt } from "../api.js";

export default function RouteLab({ scenario, events, risk, onRoute }) {
  const fields = scenario.airfields;
  const [form, setForm] = useState({ origin: "LFMI", destination: "LGKL", aircraft_type: "A400M" });
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function run() {
    setError("");
    try {
      const r = await api.compare({ ...form, events, risk });
      setResult(r);
      onRoute(r.found ? r.dijkstra.coords : null);
      if (!r.found) setError("No cleared route exists under the current problems and safety level.");
    } catch (e) { setError(e.message); }
  }

  return (
    <div className="lab">
      <div className="lab-form">
        <label>From<select value={form.origin} onChange={set("origin")}>{fields.map((a) => <option key={a.id} value={a.id}>{cityName(a)} ({a.icao})</option>)}</select></label>
        <label>To<select value={form.destination} onChange={set("destination")}>{fields.map((a) => <option key={a.id} value={a.id}>{cityName(a)} ({a.icao})</option>)}</select></label>
        <label>Aircraft<select value={form.aircraft_type} onChange={set("aircraft_type")}>{scenario.aircraft_types.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}</select></label>
        <button type="button" className="primary" onClick={run}>Find fastest route</button>
      </div>
      {error && <p className="error">{error}</p>}
      {result?.found && (
        <table className="lab-table">
          <thead><tr><th>Method</th><th>Flight time</th><th>Distance</th><th>Worst weather</th><th>Steps checked</th><th>Run time</th></tr></thead>
          <tbody>
            <tr><td>Dijkstra</td><td>{fmt(result.dijkstra.hours, 2)} h</td><td>{fmt(result.dijkstra.km)} km</td><td>{riskLabel(result.dijkstra.max_risk)} ({result.dijkstra.max_risk.toFixed(2)})</td><td>{fmt(result.dijkstra.relaxations)}</td><td>{fmt(result.dijkstra.ms, 1)} ms</td></tr>
            <tr><td>Bellman-Ford</td><td>{fmt(result.bellman_ford.hours, 2)} h</td><td>{fmt(result.bellman_ford.km)} km</td><td>{riskLabel(result.bellman_ford.max_risk)} ({result.bellman_ford.max_risk.toFixed(2)})</td><td>{fmt(result.bellman_ford.relaxations)}</td><td>{fmt(result.bellman_ford.ms, 1)} ms</td></tr>
          </tbody>
        </table>
      )}
      {result?.found && <p className="small muted">Both methods find the same dashed route on the map. Dijkstra needs {fmt(result.bellman_ford.relaxations / result.dijkstra.relaxations, 0)}× fewer checks than Bellman-Ford because flight times are always positive.</p>}
    </div>
  );
}
