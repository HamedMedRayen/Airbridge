// Turns an engine plan into a compact fact sheet for the LLM.
// Every number the model may quote is computed here, so it never has to do arithmetic.

const r1 = (x) => Math.round(x * 10) / 10;
const clock = (h) => `day ${Math.floor(h / 24) + 1} ${String(Math.floor(h % 24)).padStart(2, "0")}:${String(Math.round((h % 1) * 60) % 60).padStart(2, "0")}`;

export function buildFacts(scenario, plan, baseline, versus = null) {
  const field = Object.fromEntries(scenario.airfields.map((a) => [a.id, a]));
  const cargo = Object.fromEntries(scenario.cargo.map((c) => [c.code, c.name]));
  const events = Object.fromEntries(scenario.events.map((e) => [e.id, e]));
  const name = (id) => (field[id] ? `${field[id].name} (${id})` : id);
  const m = plan.metrics, b = baseline.metrics;

  const perAircraft = {};
  for (const s of plan.sorties) {
    const a = (perAircraft[s.tail] ??= { tail: s.tail, type: s.type, sorties: 0, tonnes: 0, flight_hours: 0 });
    a.sorties += 1; a.tonnes += s.tonnes; a.flight_hours = r1(a.flight_hours + s.flight_hours);
  }

  const shortfalls = m.by_need
    .filter((n) => n.delivered < n.needed)
    .map((n) => ({ airfield: name(n.airfield), cargo: cargo[n.cargo], needed_t: n.needed, delivered_t: n.delivered, missing_t: n.needed - n.delivered }))
    .sort((x, y) => y.missing_t - x.missing_t);

  const blocked = plan.missions.filter((x) => !x.feasible)
    .map((x) => `${x.tail} cannot serve ${name(x.dest)}: ${x.reason}`);

  const sameAsBaseline = plan.id === baseline.id;
  const mode = scenario.risk_modes?.find((r) => r.id === (plan.risk || "off"));
  const weather = {
    tolerance: mode ? `${mode.label}` : "Ignore weather risk",
    how_it_works: plan.risk === "off" || !plan.risk
      ? "Weather risk is ignored: routes take the fastest path even through storms or turbulence."
      : `Legs with weather risk above ${mode.limit} are not flown, routes bend around risky weather, and airfields with weather risk above ${mode.field_limit} receive no sortie.`,
    forecast: scenario.wind,
    km_flown_in_risky_weather: m.risky_km,
    sorties_through_risky_weather: m.risky_sorties,
    worst_risk_on_any_sortie: m.max_risk,
    risk_scale: "0 = calm, 0.4 = noticeable risk, 0.7 = high risk, 1 = do not fly",
    destination_weather: scenario.airfields.filter((a) => a.role === "relief")
      .map((a) => ({ airfield: name(a.id), risk: plan.weather_fields?.[a.id]?.risk ?? null, cause: plan.weather_fields?.[a.id]?.cause || null })),
  };
  return {
    scenario: scenario.meta.scenario,
    situation: "Earthquake in southern Greece. Relief cargo is flown from depots to damaged airfields over a 48-hour window.",
    data_source: scenario.source,
    wind: scenario.wind,
    disruptions: plan.events.map((id) => ({ title: events[id]?.title, detail: events[id]?.detail })),
    replanned_at: plan.events.length ? clock(plan.now_hours) : null,
    totals: {
      delivered_t: m.delivered_t, needed_t: m.needed_t, coverage_pct: m.coverage_pct,
      delivered_on_day1_t: m.delivered_day1_t,
      medical_delivered_t: m.medical_t, medical_needed_t: m.medical_needed_t,
      sorties: m.sorties, flight_hours: m.flight_hours, fuel_t: m.fuel_t,
      fuel_per_delivered_tonne: r1(m.fuel_t / Math.max(m.delivered_t, 1)),
    },
    change_vs_undisrupted_plan: sameAsBaseline ? "this is the undisrupted plan with the same weather tolerance" : {
      delivered_t: m.delivered_t - b.delivered_t,
      medical_t: m.medical_t - b.medical_t,
      delivered_on_day1_t: m.delivered_day1_t - b.delivered_day1_t,
      sorties: m.sorties - b.sorties,
      km_in_risky_weather: m.risky_km - b.risky_km,
      fuel_t: r1(m.fuel_t - b.fuel_t),
      priority_score_pct: r1((100 * (m.score - b.score)) / b.score),
    },
    weather_risk: weather,
    versus_simple_rule: versus ? {
      rule: "Whenever an aircraft is free, send it to the airfield with the most urgent unmet need, loaded with the most urgent cargo first (how a planner might work by hand). Same aircraft, routes and constraints as the optimizer.",
      same_starting_point: plan.events.length ? "both continue from the same sorties already flown before the disruption" : "both plan the full 48 hours",
      rule_delivered_t: versus.rule.metrics.delivered_t,
      rule_medical_t: versus.rule.metrics.medical_t,
      optimizer_extra_delivered_t: versus.gain.delivered_t,
      optimizer_extra_medical_t: versus.gain.medical_t,
      optimizer_extra_on_day1_t: versus.gain.day1_t,
      optimizer_priority_score_gain_pct: versus.gain.score_pct,
    } : "not available",
    aircraft: Object.values(perAircraft),
    grounded_or_unused: scenario.aircraft.map((a) => a.tail).filter((t) => !perAircraft[t]),
    shortfalls: shortfalls.slice(0, 8),
    constraints_that_block_missions: blocked,
    first_sorties: plan.sorties.slice(0, 8).map((s) => ({
      id: s.id, aircraft: s.tail, to: name(s.dest), takes_off: clock(s.takeoff_h), lands: clock(s.arrive_h),
      cargo: Object.entries(s.loads).filter(([, t]) => t > 0).map(([c, t]) => `${t} t ${cargo[c]}`).join(", "),
      refuel_stop: s.refuel_at ? name(s.refuel_at) : null, already_flown: s.frozen,
    })),
    solver: plan.solver.status === "optimal" ? "proven optimal" : `good plan, within ${plan.solver.gap_pct}% of the best possible score`,
    weights: "priority score = cargo priority (medical 10, water 6, shelter 3) x airfield severity x tonnes; tonnes arriving on day 2 count 30% less",
  };
}

// Two plans side by side for the comparison analyst. Differences are B minus A, computed here so the model never subtracts.
export function buildComparison(scenario, a, b) {
  const field = Object.fromEntries(scenario.airfields.map((f) => [f.id, f]));
  const cargo = Object.fromEntries(scenario.cargo.map((c) => [c.code, c.name]));
  const events = Object.fromEntries(scenario.events.map((e) => [e.id, e.title]));
  const mode = (id) => scenario.risk_modes?.find((r) => r.id === (id || "off"))?.label || id;
  const side = ({ label, plan }) => {
    const m = plan.metrics;
    return {
      label,
      settings: {
        problems: plan.events.length ? plan.events.map((id) => events[id] || id) : "none (normal day)",
        problems_start: plan.events.length ? clock(plan.now_hours) : null,
        weather_tolerance: mode(plan.risk),
        departure_country: plan.depart_country || "all",
        arrival_country: plan.arrive_country || "all",
      },
      delivered_t: m.delivered_t, needed_t: m.needed_t, coverage_pct: m.coverage_pct,
      medical_t: m.medical_t, medical_needed_t: m.medical_needed_t, delivered_on_day1_t: m.delivered_day1_t,
      sorties: m.sorties, flight_hours: m.flight_hours, fuel_t: m.fuel_t,
      fuel_per_delivered_tonne: r1(m.fuel_t / Math.max(m.delivered_t, 1)),
      km_in_risky_weather: m.risky_km, priority_score: m.score,
    };
  };
  const A = side(a), B = side(b);
  const diff = {};
  for (const k of ["delivered_t", "coverage_pct", "medical_t", "delivered_on_day1_t", "sorties", "flight_hours", "fuel_t",
    "fuel_per_delivered_tonne", "km_in_risky_weather", "priority_score"]) diff[k] = r1(B[k] - A[k]);
  diff.priority_score_pct = r1((100 * (B.priority_score - A.priority_score)) / Math.max(A.priority_score, 1));

  const needs = (plan) => Object.fromEntries(plan.metrics.by_need.map((n) => [`${n.airfield}|${n.cargo}`, n]));
  const na = needs(a.plan), nb = needs(b.plan);
  const changes = [...new Set([...Object.keys(na), ...Object.keys(nb)])].map((k) => {
    const [af, c] = k.split("|");
    const x = na[k] || { needed: nb[k].needed, delivered: 0, day1: 0 }, y = nb[k] || { needed: x.needed, delivered: 0, day1: 0 };
    return { airfield: `${field[af]?.name || af} (${af})`, cargo: cargo[c] || c, needed_t: Math.max(x.needed, y.needed),
      a_delivered_t: x.delivered, b_delivered_t: y.delivered, difference_t: y.delivered - x.delivered,
      a_day1_t: x.day1, b_day1_t: y.day1 };
  }).filter((r) => r.difference_t !== 0 || r.a_day1_t !== r.b_day1_t)
    .sort((p, q) => Math.abs(q.difference_t) - Math.abs(p.difference_t));

  return {
    situation: "Earthquake in southern Greece. Relief cargo is flown from depots to damaged airfields over a 48-hour window.",
    how_to_read: "Scenario A and scenario B are two separate plans computed by the optimizer. 'b_minus_a' is B minus A: positive means B has more.",
    scenario_a: A, scenario_b: B, b_minus_a: diff,
    where_the_difference_lands: changes.slice(0, 10),
    weights: "priority score = cargo priority (medical 10, water 6, shelter 3) x airfield severity x tonnes; tonnes arriving on day 2 count 30% less",
  };
}
