import { RISK_LABELS, fieldNames, fmt } from "../api.js";

// Why the map looks the way it does: for each relief airfield, who flies there and by which route, what the safety
// level changed (detours around weather, airfields skipped), and what the fuel bases are used for. Built only from the
// plan the engine returned (its missions keep the reason when a flight is impossible).
const minutes = (h) => `${fmt(Math.abs(h) * 60)} min`;

export default function RouteNotes({ plan, scenario }) {
  if (!plan.missions?.length) return null;
  const names = fieldNames(scenario);
  const mode = scenario.risk_modes.find((m) => m.id === (plan.risk || "off"));
  const relief = [...new Set(plan.metrics.by_need.map((n) => n.airfield))];
  const flown = plan.sorties.filter((s) => s.tonnes > 0);

  const rows = relief.map((dest) => {
    const missions = plan.missions.filter((m) => m.dest === dest);
    const used = flown.filter((s) => s.dest === dest);
    const tails = [...new Set(used.map((s) => s.tail))];
    if (!missions.some((m) => m.feasible)) {
      const reasons = [...new Set(missions.map((m) => m.reason).filter(Boolean))];
      return { dest, tone: "short", text: `No flight possible: ${reasons.join("; ")}.` };
    }
    if (!used.length) {
      return { dest, tone: "short", text: "Reachable, but no aircraft time or cargo was left for it after more urgent needs." };
    }
    const notes = [];
    const ms = missions.filter((m) => m.feasible && tails.includes(m.tail));
    const detour = Math.max(...ms.map((m) => (m.fast_out_hours != null ? m.out_hours - m.fast_out_hours : 0)));
    const avoided = ms.find((m) => m.fast_out_max_risk != null && m.fast_out_max_risk > m.out_max_risk + 0.01);
    if (detour > 0.02 && avoided) {
      notes.push(`route bends around weather (+${minutes(detour)} out, worst score ${avoided.fast_out_max_risk.toFixed(2)} → ${avoided.out_max_risk.toFixed(2)})`);
    } else if (plan.risk !== "off") {
      notes.push("same route as Speed first (nothing to avoid on the way)");
    }
    const stops = [...new Set(used.map((s) => s.refuel_at).filter(Boolean))];
    if (stops.length) notes.push(`refuels at ${stops.map((f) => names[f] || f).join(", ")} on the way back, which lets it carry more`);
    const blocked = missions.filter((m) => !m.feasible && m.reason);
    if (blocked.length) notes.push(`${blocked.map((m) => m.tail).join(", ")} cannot go (${blocked[0].reason})`);
    return { dest, tone: "", text: `${tails.join(", ")}${notes.length ? ": " + notes.join("; ") : ""}.` };
  });

  const support = scenario.airfields.filter((a) => a.fuel && a.role === "support");
  const fieldRisk = (id) => plan.weather_fields?.[id]?.risk ?? 0;
  const stopUse = Object.fromEntries(support.map((a) => [a.id, flown.filter((s) => s.refuel_at === a.id).length]));

  return (
    <details className="route-notes" open>
      <summary className="kpi-label">Why these routes?</summary>
      <p className="small muted">
        Safety level <strong>{RISK_LABELS[mode?.id] || mode?.label}</strong>:{" "}
        {mode?.id === "off" ? "fastest route with the wind, weather ignored." :
          `legs with a weather score above ${mode.limit.toFixed(2)} are not flown, each leg costs flight time × (1 + ${fmt(mode.penalty)} × score) so routes bend around weather, and airfields scoring above ${mode.field_limit.toFixed(2)} are skipped.`}
        {plan.events.length ? " Active problems also remove the legs, airfields or aircraft they affect." : ""}
      </p>
      <ul className="small">
        {rows.map((r) => <li key={r.dest} className={r.tone}><strong>{names[r.dest]}</strong>: {r.text}</li>)}
      </ul>
      <p className="small muted">
        Fuel bases:{" "}
        {support.map((a, i) => {
          const closed = mode && fieldRisk(a.id) > mode.field_limit;
          const txt = stopUse[a.id] ? `refuel stop for ${stopUse[a.id]} flight${stopUse[a.id] > 1 ? "s" : ""}`
            : closed ? `closed by its own weather (${plan.weather_fields[a.id].cause}, ${fieldRisk(a.id).toFixed(2)})`
              : "not needed (every flight gets home or carries more without stopping there)";
          return <span key={a.id}>{i ? " · " : ""}{names[a.id]}: {txt}</span>;
        })}.
      </p>
    </details>
  );
}
