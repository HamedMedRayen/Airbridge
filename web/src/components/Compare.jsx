import { useEffect, useState } from "react";
import { api, RISK_LABELS, cityName, clockLong, countryLabel, fmt } from "../api.js";
import PriceChart from "./PriceChart.jsx";

// Impact page: pick two scenarios, plan both with the optimizer and put them side by side, then ask the
// what-if analyst (Dr. Inès Varga) what the difference means. Every number shown comes from the two plans.

const ICONS = { RUNWAY_DAMAGE: "▤", AIRSPACE_CLOSED: "⊘", STORM: "≋", AIRCRAFT_DOWN: "✕", DEMAND_SURGE: "+" };
const SHORT = { RUNWAY_DAMAGE: "Runway hit", AIRSPACE_CLOSED: "Airspace closed", STORM: "Storm", AIRCRAFT_DOWN: "Plane down", DEMAND_SURGE: "Medical surge" };
const START_HOURS = [0, 6, 12, 24, 36];
const NORMAL = { events: [], risk: "off", now: 6, depart: "", arrive: "" };

// One click sets both sides and runs the comparison.
const QUESTIONS = [
  { q: "How much does the storm cost us?", a: {}, b: { events: ["ionian_storm"] } },
  { q: "What if the Kalamata runway is hit?", a: {}, b: { events: ["runway_kalamata"] } },
  { q: "Can we cope with one plane down?", a: {}, b: { events: ["atlas02_down"] } },
  { q: "Speed first or safety first?", a: { risk: "off" }, b: { risk: "cautious" } },
  { q: "Storm at dawn or on day 2?", a: { events: ["ionian_storm"], now: 0 }, b: { events: ["ionian_storm"], now: 24 } },
  { q: "Could France do it alone?", a: {}, b: { depart: "FR" } },
  { q: "Normal day vs. everything going wrong", a: {}, b: { events: "all" } },
];

const SUGGESTIONS = [
  "Which scenario is better for people on the ground?",
  "Where does the difference hurt most?",
  "Is this trade-off worth it?",
  "Explique-moi la différence en français.",
];

export function scenarioLabel(s, scenario) {
  const types = Object.fromEntries(scenario.events.map((e) => [e.id, e.type]));
  const parts = [s.events.length ? s.events.map((id) => SHORT[types[id]] || id).join(" + ") : "Normal day"];
  if (s.events.length) parts.push(`from ${clockLong(s.now)}`);
  if (s.risk !== "off") parts.push(RISK_LABELS[s.risk]);
  if (s.depart) parts.push(`only from ${countryLabel(s.depart).split(" ")[0]}`);
  if (s.arrive) parts.push(`only to ${countryLabel(s.arrive).split(" ")[0]}`);
  return parts.join(", ");
}

function ScenarioEditor({ side, value, onChange, scenario }) {
  const set = (patch) => onChange({ ...value, ...patch });
  const toggle = (id) => set({ events: value.events.includes(id) ? value.events.filter((x) => x !== id) : [...value.events, id] });
  const fieldById = Object.fromEntries(scenario.airfields.map((a) => [a.id, a]));
  const departs = [...new Set(scenario.aircraft.map((ac) => fieldById[ac.base]?.country).filter(Boolean))].sort();
  const arrives = [...new Set(scenario.airfields.filter((a) => a.role === "relief").map((a) => a.country))].sort();
  return (
    <fieldset className={`cmp-side side-${side.toLowerCase()}`}>
      <legend><span className="cmp-badge">{side}</span>Scenario {side}</legend>
      <p className="cmp-label">{scenarioLabel(value, scenario)}</p>

      <span className="cmp-field">What goes wrong?</span>
      <div className="cmp-chips" role="group" aria-label={`Problems in scenario ${side}`}>
        {scenario.events.map((e) => (
          <button key={e.id} type="button" className={`cmp-chip ${value.events.includes(e.id) ? "on" : ""}`}
            aria-pressed={value.events.includes(e.id)} title={e.detail} onClick={() => toggle(e.id)}>
            <span aria-hidden="true">{ICONS[e.type]}</span>{e.title}
          </button>
        ))}
      </div>

      <div className="cmp-row">
        <label>
          <span className="cmp-field">Problems start</span>
          <select value={value.now} disabled={!value.events.length} onChange={(e) => set({ now: Number(e.target.value) })}>
            {START_HOURS.map((h) => <option key={h} value={h}>{clockLong(h)}</option>)}
          </select>
        </label>
        <label>
          <span className="cmp-field">Flight safety</span>
          <select value={value.risk} onChange={(e) => set({ risk: e.target.value })}>
            {scenario.risk_modes.map((m) => <option key={m.id} value={m.id}>{RISK_LABELS[m.id] || m.label}</option>)}
          </select>
        </label>
        <label>
          <span className="cmp-field">Planes from</span>
          <select value={value.depart} onChange={(e) => set({ depart: e.target.value })}>
            <option value="">All countries</option>
            {departs.map((c) => <option key={c} value={c}>{countryLabel(c)}</option>)}
          </select>
        </label>
        <label>
          <span className="cmp-field">Aid to</span>
          <select value={value.arrive} onChange={(e) => set({ arrive: e.target.value })}>
            <option value="">All countries</option>
            {arrives.map((c) => <option key={c} value={c}>{countryLabel(c)}</option>)}
          </select>
        </label>
      </div>
    </fieldset>
  );
}

const METRICS = [
  { label: "Aid delivered in 48 h", get: (m) => m.delivered_t, unit: " t", better: 1, sub: (m) => `${fmt(m.coverage_pct)}% of needs` },
  { label: "Medical aid", get: (m) => m.medical_t, unit: " t", better: 1, sub: (m) => `of ${fmt(m.medical_needed_t)} t needed` },
  { label: "Arrives on day 1", get: (m) => m.delivered_day1_t, unit: " t", better: 1 },
  { label: "Priority score", get: (m) => m.score, unit: "", better: 1, sub: () => "urgent cargo to the worst-hit places counts most" },
  { label: "Round-trip flights", get: (m) => m.sorties, unit: "", better: 0 },
  { label: "Fuel per tonne delivered", get: (m) => m.fuel_t / Math.max(m.delivered_t, 1), unit: " t", better: -1, digits: 2 },
  { label: "Distance in rough weather", get: (m) => m.risky_km, unit: " km", better: -1 },
];

function signed(n, digits = 0) {
  const r = Number(n.toFixed(digits));
  return r === 0 ? "same" : `${r > 0 ? "+" : "−"}${fmt(Math.abs(r), digits)}`;
}

function MetricTable({ a, b }) {
  return (
    <table className="cmp-table">
      <caption className="sr-only">Scenario A and B side by side</caption>
      <thead><tr><th scope="col">Measure</th><th scope="col"><span className="cmp-badge">A</span></th><th scope="col"><span className="cmp-badge">B</span></th><th scope="col">B vs. A</th></tr></thead>
      <tbody>
        {METRICS.map((k) => {
          const x = k.get(a.metrics), y = k.get(b.metrics), d = y - x, max = Math.max(x, y, 1e-9);
          const r = Number(d.toFixed(k.digits || 0));
          const tone = r === 0 || !k.better ? "neutral" : r * k.better > 0 ? "good" : "bad";
          return (
            <tr key={k.label}>
              <th scope="row">{k.label}{k.sub && <small>{k.sub(b.metrics)}</small>}</th>
              <td><span className="cmp-val">{fmt(x, k.digits || 0)}{k.unit}</span><span className="cmp-bar a" style={{ width: `${(100 * x) / max}%` }} /></td>
              <td><span className="cmp-val">{fmt(y, k.digits || 0)}{k.unit}</span><span className="cmp-bar b" style={{ width: `${(100 * y) / max}%` }} /></td>
              <td><span className={`cmp-delta ${tone}`}>{signed(d, k.digits || 0)}{r !== 0 ? k.unit : ""}</span></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function byAirfield(plan) {
  const out = {};
  for (const n of plan.metrics.by_need) {
    const r = (out[n.airfield] ??= { needed: 0, delivered: 0, day1: 0 });
    r.needed += n.needed; r.delivered += n.delivered; r.day1 += n.day1;
  }
  return out;
}

function AirfieldTable({ a, b, scenario }) {
  const fa = byAirfield(a), fb = byAirfield(b);
  const relief = scenario.airfields.filter((f) => f.role === "relief" && (fa[f.id] || fb[f.id]));
  return (
    <div className="cmp-fields">
      <h3>Who feels the difference</h3>
      <p className="muted small">Share of each town's needs that arrives within 48 hours.</p>
      {relief.map((f) => {
        const x = fa[f.id] || { needed: fb[f.id].needed, delivered: 0 }, y = fb[f.id] || { needed: x.needed, delivered: 0 };
        const need = Math.max(x.needed, y.needed, 1), d = y.delivered - x.delivered;
        return (
          <div key={f.id} className="cmp-field-row">
            <span className="cmp-town">{cityName(f)}<small>needs {fmt(need)} t</small></span>
            <span className="cmp-pair">
              <span className="cmp-track"><span className="cmp-bar a" style={{ width: `${(100 * x.delivered) / need}%` }} /></span>
              <span className="cmp-track"><span className="cmp-bar b" style={{ width: `${(100 * y.delivered) / need}%` }} /></span>
            </span>
            <span className={`cmp-delta ${d > 0 ? "good" : d < 0 ? "bad" : "neutral"}`}>{signed(d)}{d ? " t" : ""}</span>
          </div>
        );
      })}
    </div>
  );
}

export function verdict(A, B, scenario) {
  const a = A.plan.metrics, b = B.plan.metrics, d = b.delivered_t - a.delivered_t;
  const fa = byAirfield(A.plan), fb = byAirfield(B.plan);
  const names = Object.fromEntries(scenario.airfields.map((f) => [f.id, cityName(f)]));
  const swings = Object.keys({ ...fa, ...fb }).map((id) => [id, (fb[id]?.delivered || 0) - (fa[id]?.delivered || 0)])
    .filter(([, x]) => x !== 0).sort((p, q) => Math.abs(q[1]) - Math.abs(p[1]));
  if (d === 0 && a.score === b.score) return "Both scenarios deliver exactly the same aid to the same places.";
  const parts = [d === 0
    ? "Both deliver the same tonnage, but to different places or on different days."
    : `Scenario B delivers ${fmt(Math.abs(d))} t ${d < 0 ? "less" : "more"} aid than A (${signed((100 * d) / Math.max(a.delivered_t, 1), 1)}%).`];
  const med = b.medical_t - a.medical_t;
  if (med) parts.push(`Medical aid: ${signed(med)} t.`);
  if (swings.length) parts.push(`The biggest change is at ${names[swings[0][0]] || swings[0][0]} (${signed(swings[0][1])} t).`);
  return parts.join(" ");
}

function Advisor({ comparer, result }) {
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState("");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [facts, setFacts] = useState(null);
  const [showFacts, setShowFacts] = useState(false);
  const first = comparer.name.split(" ")[1];
  const sides = result && [{ plan_id: result.a.plan.id, label: `A: ${result.a.label}` }, { plan_id: result.b.plan.id, label: `B: ${result.b.label}` }];

  useEffect(() => { setAnswer(""); setAsked(""); setFacts(null); setError(""); }, [result]);
  useEffect(() => {
    if (sides && showFacts && !facts) api.comparerFacts(...sides).then(setFacts).catch(() => {});
  }, [showFacts, facts, result]); // eslint-disable-line react-hooks/exhaustive-deps

  async function ask(q) {
    if (!sides) return;
    setBusy(true); setError(""); setAnswer(""); setAsked(q || "Compare these two scenarios for me.");
    try { await api.comparerBrief(sides[0], sides[1], q, (t) => setAnswer((x) => x + t)); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  return (
    <aside className="cmp-advisor" aria-label={`${comparer.name}, ${comparer.role}`}>
      <div className="cmp-advisor-head">
        <span className="avatar" aria-hidden="true">{comparer.name.replace(/^Dr\.\s/, "").split(" ").map((p) => p[0]).join("")}</span>
        <div>
          <strong>{comparer.name}</strong>
          <small>{comparer.role}. {comparer.voice}</small>
        </div>
      </div>
      <details className="backstory">
        <summary>Who is {first}?</summary>
        <p>{comparer.backstory}</p>
      </details>
      {!result ? (
        <p className="muted small">Run a comparison and {first} will tell you what the difference means for people on the ground.</p>
      ) : (
        <>
          <div className="suggestions">
            {SUGGESTIONS.map((s) => <button key={s} type="button" disabled={busy} onClick={() => { setQuestion(s); ask(s); }}>{s}</button>)}
          </div>
          <div className="answer" aria-live="polite">
            {asked && <p className="asked">{asked}</p>}
            {answer && answer.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}
            {busy && !answer && <p className="muted">{first} is putting the two plans side by side…</p>}
            {!asked && <p className="muted">Pick a question or ask your own. {first} uses only the numbers from these two plans.</p>}
            {error && <p className="error">{error}</p>}
          </div>
          <form className="ask" onSubmit={(e) => { e.preventDefault(); ask(question); }}>
            <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={`Ask ${first} about A vs. B`} aria-label={`Your question for ${first}`} />
            <button type="submit" className="primary" disabled={busy}>{busy ? "Thinking…" : question.trim() ? "Ask" : `Ask ${first}`}</button>
          </form>
          <label className="facts-toggle"><input type="checkbox" checked={showFacts} onChange={(e) => setShowFacts(e.target.checked)} /> Show the numbers {first} reads</label>
          {showFacts && <pre className="facts">{facts ? JSON.stringify(facts, null, 2) : "Loading…"}</pre>}
        </>
      )}
    </aside>
  );
}

export default function Compare({ scenario, initial }) {
  const valid = new Set(scenario.events.map((e) => e.id));
  const startB = initial && (initial.events.length || initial.depart || initial.arrive || initial.risk !== "off")
    ? { ...NORMAL, ...initial } : { ...NORMAL, events: ["ionian_storm"].filter((id) => valid.has(id)) };
  const [a, setA] = useState(NORMAL);
  const [b, setB] = useState(startB);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [price, setPrice] = useState(null);
  const [priceBusy, setPriceBusy] = useState(false);
  const [comparer, setComparer] = useState(null);

  useEffect(() => { api.comparer().then(setComparer).catch(() => {}); }, []);

  const fix = (s) => ({ ...NORMAL, ...s, events: s.events === "all" ? [...valid] : (s.events || []).filter((id) => valid.has(id)) });
  const plan = (s) => api.plan(s.events, s.events.length ? s.now : 0, s.risk, s.depart, s.arrive);

  async function run(sa = a, sb = b) {
    setError(""); setPrice(null);
    try {
      setBusy("A"); const pa = await plan(sa);
      setBusy("B"); const pb = await plan(sb);
      setResult({ a: { label: scenarioLabel(sa, scenario), settings: sa, plan: pa.plan }, b: { label: scenarioLabel(sb, scenario), settings: sb, plan: pb.plan } });
    } catch (e) { setError(e.message); } finally { setBusy(""); }
  }
  function pick(item) {
    const sa = fix(item.a), sb = fix(item.b);
    setA(sa); setB(sb); run(sa, sb);
  }
  async function breakdown() {
    const s = result.b.settings;
    setPriceBusy(true);
    try { setPrice(await api.price(s.events, s.now, s.risk, s.depart, s.arrive)); } catch (e) { setError(e.message); }
    finally { setPriceBusy(false); }
  }

  const changed = result && (JSON.stringify(result.a.settings) !== JSON.stringify(a) || JSON.stringify(result.b.settings) !== JSON.stringify(b));
  const same = JSON.stringify(fix(a)) === JSON.stringify(fix(b));

  return (
    <div className="compare">
      <div className="cmp-main">
        <div className="cmp-questions">
          <span className="cmp-field">Quick questions</span>
          <div className="presets" role="group" aria-label="Ready-made comparisons">
            {QUESTIONS.map((item) => <button key={item.q} type="button" className="preset" disabled={!!busy} onClick={() => pick(item)}>{item.q}</button>)}
          </div>
        </div>

        <div className="cmp-sides">
          <ScenarioEditor side="A" value={a} onChange={setA} scenario={scenario} />
          <span className="cmp-vs" aria-hidden="true">vs</span>
          <ScenarioEditor side="B" value={b} onChange={setB} scenario={scenario} />
        </div>

        <div className="cmp-go">
          <button type="button" className={`primary ${changed ? "dirty" : ""}`} onClick={() => run()} disabled={!!busy || same}>
            {busy ? `Planning scenario ${busy}…` : "Compare A and B"}
          </button>
          <span className="muted small">
            {same ? "A and B are identical: change one of them." : busy ? "The optimizer plans each scenario in full; this takes a few seconds." :
              changed ? "Settings changed. Compare again to update the results." : "Each scenario is planned in full by the optimizer."}
          </span>
        </div>
        {error && <p className="error" role="alert">{error}</p>}

        {result && (
          <div className={`cmp-results ${busy ? "stale" : ""}`}>
            <p className="cmp-verdict">{verdict(result.a, result.b, scenario)}</p>
            <div className="cmp-grid">
              <MetricTable a={result.a.plan} b={result.b.plan} />
              <AirfieldTable a={result.a.plan} b={result.b.plan} scenario={scenario} />
            </div>
            {result.b.settings.events.length > 1 && (
              <div className="cmp-breakdown">
                <h3>Which of B's problems hurts most?</h3>
                {price ? <PriceChart rows={price} /> : (
                  <>
                    <p className="muted small">Plans each of scenario B's {result.b.settings.events.length} problems on its own, then all together, against a normal day.</p>
                    <button type="button" onClick={breakdown} disabled={priceBusy}>{priceBusy ? "Comparing…" : "Cost of each problem"}</button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {comparer && <Advisor comparer={comparer} result={result} />}
    </div>
  );
}
