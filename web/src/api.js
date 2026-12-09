async function call(path, body) {
  const res = await fetch(`/api${path}`, body ? {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export const api = {
  scenario: () => call("/scenario"),
  map: () => call("/map"),
  graph: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return call(`/graph${qs ? `?${qs}` : ""}`);
  },
  analysts: () => call("/analysts"),
  plan: (events, now_hours, risk, depart_country = "", arrive_country = "") =>
    call("/plans", { events, now_hours, risk, depart_country, arrive_country }),
  price: (events, now_hours, risk, depart_country = "", arrive_country = "") =>
    call("/plans/price", { events, now_hours, risk, depart_country, arrive_country }),
  weather: () => call("/weather"),
  versusRule: (planId) => call(`/plans/${planId}/versus-rule`),
  riskCost: () => call("/plans/risk-cost"),
  compare: (body) => call("/routes/compare", body),
  facts: (planId) => call(`/analysts/facts/${planId}`),
  async brief(persona, plan_id, question, onText) {
    const res = await fetch(`/api/analysts/${persona}/brief`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ plan_id, question }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "The analyst could not be reached");
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      onText(decoder.decode(value, { stream: true }));
    }
  },
};

export const TAIL_COLORS = { "ATLAS-01": "#338ced", "ATLAS-02": "#e76624", "CASA-01": "#00a888", "HERC-01": "#9887ef" };
export const CARGO_NAMES = { MED: "Medical", WAT: "Water and food", SHE: "Shelter" };
export const RISK_LABELS = { off: "Speed first", balanced: "Balanced", cautious: "Safety first" };
export const COUNTRY_NAMES = { FR: "France", IT: "Italy", GR: "Greece", MT: "Malta" };
export const countryLabel = (code) => (COUNTRY_NAMES[code] ? `${COUNTRY_NAMES[code]} (${code})` : code);

export const cityName = (airfield) => airfield.name.split(" ")[0].split("-")[0];
export const fieldNames = (scenario) =>
  Object.fromEntries(scenario.airfields.map((a) => [a.id, cityName(a)]));

export const riskLabel = (r) => (r >= 0.7 ? "High risk" : r >= 0.4 ? "Moderate risk" : "Calm");

export const clock = (h) =>
  `D${Math.floor(h / 24) + 1} ${String(Math.floor(h % 24)).padStart(2, "0")}:${String(Math.round((h % 1) * 60) % 60).padStart(2, "0")}`;
export const clockLong = (h) =>
  `Day ${Math.floor(h / 24) + 1}, ${String(Math.floor(h % 24)).padStart(2, "0")}:${String(Math.round((h % 1) * 60) % 60).padStart(2, "0")}`;
export const fmt = (n, d = 0) => Number(n).toLocaleString("en-GB", { maximumFractionDigits: d, minimumFractionDigits: d });
