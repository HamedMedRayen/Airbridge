import { RISK_LABELS, clockLong, countryLabel } from "../api.js";

const ICONS = { RUNWAY_DAMAGE: "▤", AIRSPACE_CLOSED: "⊘", STORM: "≋", AIRCRAFT_DOWN: "✕", DEMAND_SURGE: "+" };

const RISK_TEXT = {
  off: "Fastest routes, even through storms and turbulence.",
  balanced: "Avoids high-risk weather and detours around rough patches.",
  cautious: "Flies only in calm weather; stormy or gusty airfields are skipped.",
};

export default function Disruptions({
  scenario, selected, setSelected, nowHours, setNowHours,
  onReplan, busy, dirty, risk, setRisk,
  departCountry, setDepartCountry, arriveCountry, setArriveCountry,
}) {
  const toggle = (id) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const valid = new Set(scenario.events.map((e) => e.id));
  const fieldById = Object.fromEntries(scenario.airfields.map((a) => [a.id, a]));
  const departCountries = [...new Set(scenario.aircraft.map((ac) => fieldById[ac.base]?.country).filter(Boolean))].sort();
  const arriveCountries = [...new Set(scenario.airfields.filter((a) => a.role === "relief").map((a) => a.country))].sort();
  const presets = [
    { label: "Normal day", ids: [] },
    { label: "Runway hit", ids: ["runway_kalamata"].filter((id) => valid.has(id)) },
    { label: "Storm + airspace", ids: ["ionian_storm", "italy_airspace"].filter((id) => valid.has(id)) },
    { label: "All problems", ids: scenario.events.map((e) => e.id) },
  ];
  const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

  return (
    <div className="disruptions">
      <h3>Flight safety level</h3>
      <div className="segmented" role="radiogroup" aria-label="Flight safety level">
        {scenario.risk_modes.map((m) => (
          <label key={m.id} className={risk === m.id ? "on" : ""}>
            <input type="radio" name="risk" value={m.id} checked={risk === m.id} onChange={() => setRisk(m.id)} />
            {RISK_LABELS[m.id] || m.label}
          </label>
        ))}
      </div>
      <p className="muted small risk-help">{RISK_TEXT[risk]}</p>

      <h3>Route country filter</h3>
      <div className="country-filter">
        <label>
          <span>Departure country</span>
          <select value={departCountry} onChange={(e) => setDepartCountry(e.target.value)}>
            <option value="">All countries</option>
            {departCountries.map((c) => <option key={c} value={c}>{countryLabel(c)}</option>)}
          </select>
        </label>
        <label>
          <span>Arrival country</span>
          <select value={arriveCountry} onChange={(e) => setArriveCountry(e.target.value)}>
            <option value="">All countries</option>
            {arriveCountries.map((c) => <option key={c} value={c}>{countryLabel(c)}</option>)}
          </select>
        </label>
      </div>

      <h3>What goes wrong?</h3>
      <p className="muted small">Pick a quick preset or toggle individual problems below.</p>
      <div className="presets" role="group" aria-label="Quick scenarios">
        {presets.map((p) => (
          <button key={p.label} type="button" className={`preset ${sameSet(selected, p.ids) ? "on" : ""}`}
            onClick={() => setSelected(p.ids)}>
            {p.label}
          </button>
        ))}
      </div>
      <ul>
        {scenario.events.map((e) => (
          <li key={e.id}>
            <label className={`event ${selected.includes(e.id) ? "on" : ""}`}>
              <input type="checkbox" checked={selected.includes(e.id)} onChange={() => toggle(e.id)} />
              <span className="event-icon" aria-hidden="true">{ICONS[e.type]}</span>
              <span><strong>{e.title}</strong><small>{e.detail}</small></span>
            </label>
          </li>
        ))}
      </ul>
      <label className={`slider ${selected.length ? "" : "off"}`}>
        <span>When does it start? <strong>{selected.length ? clockLong(nowHours) : "no problem selected"}</strong></span>
        <input type="range" min="0" max="36" step="1" value={nowHours} disabled={!selected.length}
          onChange={(e) => setNowHours(Number(e.target.value))} />
        <small className="muted">
          {selected.length
            ? "Flights that started before this time are kept as flown; only the rest is replanned. Later means more flights already done before the problem hits. Click “Apply” to see the effect."
            : "Only used when a problem is selected: a normal day is always planned from Day 1, 00:00."}
        </small>
      </label>
      <div className="actions">
        <button type="button" className={`primary ${dirty && !busy ? "dirty" : ""}`} onClick={onReplan} disabled={busy}>
          {busy === "plan" ? "Updating plan…" : dirty ? "Apply & update plan" : (selected.length || departCountry || arriveCountry) ? "Replan with filters" : "Plan normal day"}
        </button>
      </div>
      {dirty && !busy && <p className="small notice">Choices changed — click “Apply &amp; update plan”.</p>}
    </div>
  );
}
