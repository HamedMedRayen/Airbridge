import { RISK_LABELS, cityName, fmt } from "../api.js";

// The equations behind every number on the dashboard, written to match the engine code (engine/app/*.py).
// Constants that live in the data (limits, priorities, severities, duty hours) are read from the scenario, so this
// page cannot drift from what the solver actually uses.
const F = ({ children }) => <code className="formula">{children}</code>;

export default function Methods({ scenario }) {
  const modes = scenario.risk_modes;
  const relief = scenario.airfields.filter((a) => a.role === "relief");
  const duty = scenario.meta.duty_hours;
  return (
    <div className="methods">
      <p className="muted">
        Four steps turn the knowledge graph into a plan: weather is scored, routes are found on the leg network, each
        (aircraft, airfield) pair becomes a mission with a payload and a duration, and a constraint solver chooses the
        flights. Every result figure is then computed from the chosen flights.
      </p>

      <h3>1. Weather score (0 calm → 1 severe)</h3>
      <p>Each point gets the worst value of the next 24 h from the Open-Meteo forecast (clip(x) keeps x between 0 and 1):</p>
      <F>{`storms      = clip((CAPE − 300) / 1500)                 CAPE in J/kg
turbulence  = 0.6 × clip((V₃₀₀ − 130) / 130)              V₃₀₀ = wind at 300 hPa, km/h
en-route    = max(storms, turbulence)
gusts       = clip((G − 40) / 45)                       G = surface gust, km/h   (airfields only)
fog         = clip((5000 − visibility) / 4200)          visibility in m          (airfields only)
airfield    = max(en-route, gusts, fog)`}</F>
      <p>Between forecast points the score is interpolated with inverse-distance-squared weights on the 4 nearest points.
        A leg's score is the worst of 5 samples along it (start, ¼, ½, ¾, end). If the forecast cannot be reached, a fixed
        exercise picture of storm cells is used: score = peak × exp(−(distance / radius)²).</p>

      <h3>2. Routes (Dijkstra and Bellman-Ford)</h3>
      <p>For a leg of length d with bearing θ, the wind (east E, north N, km/h) at its middle is split into a tailwind and a crosswind:</p>
      <F>{`along = E·sin θ + N·cos θ          cross = E·cos θ − N·sin θ
air   = √(TAS² − cross²)            (speed left after correcting for drift)
GS    = max(air ± along, 100 km/h)  (+ flying the leg one way, − the other way)
time  = d / GS
cost  = time × (1 + penalty × score)`}</F>
      <p>A leg is removed when its score is above the level's limit, or when it crosses a closed airspace or the storm zone.
        Dijkstra returns the path of least total cost; Bellman-Ford returns the same path (all costs are positive) and is
        shown in the Route finder for comparison. The safety levels only change these three numbers:</p>
      <table className="lab-table">
        <thead><tr><th>Level</th><th>Legs removed if score &gt;</th><th>Penalty</th><th>Airfields skipped if score &gt;</th></tr></thead>
        <tbody>
          {modes.map((m) => (
            <tr key={m.id}><td>{RISK_LABELS[m.id] || m.label}</td>
              <td>{m.limit > 1 ? "none" : m.limit.toFixed(2)}</td><td>{fmt(m.penalty)}</td>
              <td>{m.field_limit > 1 ? "none" : m.field_limit.toFixed(2)}</td></tr>
          ))}
        </tbody>
      </table>
      <p>So switching level changes the map in two ways: routes bend around weather (higher penalty), and some legs and
        airfields disappear (lower limits), which can also change which refuelling stop is worth using. Two levels give
        the same plan when the weather is above both limits, or below both, at the same places.</p>

      <h3>3. Missions (one per aircraft and relief airfield)</h3>
      <F>{`range needed = (t_out + t_back to the next fuel) × cruise speed + 500 km reserve
payload      = min(max payload, payload-range curve(range needed))     linear between published points
duration     = loading + t_out + unloading + t_back (+ 60 min if it refuels), rounded up to 10 min
fuel         = (t_out + t_back) × fuel burn per hour`}</F>
      <p>The return either goes straight home or through a fuel base (Sigonella, Malta, Athens, Chania…) that takes the
        aircraft and is inside the weather limit. The option with the most tonnes per minute is kept. A mission is
        impossible, with the reason shown, if the runway is too short, the airfield's weather is above the limit, no
        cleared route exists, or no option leaves at least 1 t of payload.</p>

      <h3>4. Schedule and loads (CP-SAT, OR-Tools)</h3>
      <p>For each aircraft and its k-th possible flight: x<sub>d</sub> = 1 if it goes to airfield d, start time (10-min steps),
        y<sub>c</sub> = tonnes of cargo c, late = 1 if it flies on Day 2. Weight of a delivery:</p>
      <F>{`w(d, c) = round(priority(c) × severity(d) × 10)
maximise  Σ 10·w·y  −  Σ round(10·w·0.3)·z  −  Σ round(20·fuel)·x  −  Σ start
          where z = y if the flight is on Day 2, else 0   (Day-2 tonnes are worth 70 %)`}</F>
      <p>Priorities: {scenario.cargo.map((c) => `${c.name.toLowerCase()} ${c.priority}`).join(", ")}. Severities:{" "}
        {relief.map((a) => `${cityName(a)} ${a.severity}`).join(", ")}. Constraints:</p>
      <ul>
        <li>Σ<sub>c</sub> y<sub>c</sub> ≤ payload(d) for the chosen d, and one destination per flight.</li>
        <li>Each flight starts and ends inside one crew duty window (Day 1 or Day 2, {duty} h each); an aircraft's flights do not overlap.</li>
        <li>At each airfield, aircraft unloading at the same time ≤ its parking spots (cumulative constraint).</li>
        <li>Tonnes delivered ≤ need per airfield and cargo; tonnes loaded ≤ the depot's stock.</li>
        <li>After a problem, flights that started before its time are fixed (“already flown”) and only the rest is re-solved.</li>
      </ul>
      <p>The solver starts from the manual rule's plan and stops after 8 s (12 s for a normal day) or when it is within 0.5 %
        of the best possible. Plan quality = |best bound − plan value| / plan value.</p>

      <h3>5. Result figures</h3>
      <F>{`Aid delivered        = Σ tonnes,   coverage = delivered / needed
Delivered on Day 1   = tonnes of flights that start before 24:00 on Day 1
Priority score       = Σ w(d, c)/10 × tonnes × (0.7 if the flight starts on Day 2, else 1)
Fuel per tonne       = Σ fuel / Σ tonnes delivered
Flown in rough wx    = Σ length of legs flown (out and back) with score ≥ 0.40
Worst weather        = max over flights of (worst leg, destination airfield, refuelling airfield)
Price of a problem   = normal-day plan − plan with the problem   (solved alone, then all together)`}</F>

      <h3>6. Manual rule (the baseline)</h3>
      <p>Whenever an aircraft is free, send it to the airfield with the most urgent unmet need it can reach (largest
        w(d, c) among cargo still in its depot; shortest flight breaks ties), load the most urgent cargo first, and wait
        for the next duty window or a free parking spot when needed. It uses exactly the same missions as the solver, so
        any difference comes from the decisions alone. When very few flights are possible (e.g. bad weather closes most
        airfields), both methods often take the same decisions and the comparison shows no difference.</p>
    </div>
  );
}
