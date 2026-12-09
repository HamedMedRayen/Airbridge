import { useEffect, useState } from "react";
import { api, RISK_LABELS, countryLabel, fmt } from "./api.js";
import Hero from "./components/Hero.jsx";
import MapView from "./components/MapView.jsx";
import Timeline from "./components/Timeline.jsx";
import Kpis from "./components/Kpis.jsx";
import Disruptions from "./components/Disruptions.jsx";
import PriceChart from "./components/PriceChart.jsx";
import RouteLab from "./components/RouteLab.jsx";
import Analysts from "./components/Analysts.jsx";
import WeatherPanel from "./components/WeatherPanel.jsx";
import RuleComparison from "./components/RuleComparison.jsx";
import GraphExplorer from "./components/GraphExplorer.jsx";

const TABS = [
  { id: "schedule", label: "Flight schedule" },
  { id: "analysts", label: "Ask an AI brief" },
  { id: "impact", label: "Problem cost & weather" },
  { id: "graph", label: "Graph explorer (Neo4j)" },
  { id: "lab", label: "Technical lab" },
];

export default function App() {
  const [scenario, setScenario] = useState(null);
  const [map, setMap] = useState(null);
  const [analysts, setAnalysts] = useState([]);
  const [result, setResult] = useState(null);       // { plan, baseline }
  const [selected, setSelected] = useState([]);
  const [nowHours, setNowHours] = useState(6);
  const [risk, setRisk] = useState("off");
  const [departCountry, setDepartCountry] = useState("");
  const [arriveCountry, setArriveCountry] = useState("");
  const [applied, setApplied] = useState({ events: [], now: 6, risk: "off", depart: "", arrive: "" });
  const [weather, setWeather] = useState(null);
  const [riskCost, setRiskCost] = useState(null);
  const [versus, setVersus] = useState(null);
  const [schedule, setSchedule] = useState("optimizer");
  const [price, setPrice] = useState(null);
  const [labRoute, setLabRoute] = useState(null);
  const [tab, setTab] = useState("schedule");
  const [busy, setBusy] = useState("plan");
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api.scenario(), api.map(), api.analysts(), api.weather()])
      .then(([s, m, a, w]) => { setScenario(s); setMap(m); setAnalysts(a); setWeather(w); return api.plan([], 0, "off"); })
      .then((r) => { setResult(r); api.riskCost().then(setRiskCost).catch(() => {}); })
      .catch((e) => setError(e.message))
      .finally(() => setBusy(""));
  }, []);

  useEffect(() => {
    if (!result) return;
    setVersus(null);
    api.versusRule(result.plan.id).then(setVersus).catch(() => setVersus({ error: true }));
  }, [result]);

  async function replan() {
    setBusy("plan"); setError("");
    try {
      setResult(await api.plan(selected, nowHours, risk, departCountry, arriveCountry));
      setApplied({ events: selected, now: nowHours, risk, depart: departCountry, arrive: arriveCountry });
    }
    catch (e) { setError(e.message); } finally { setBusy(""); }
  }
  async function priceAll() {
    setBusy("price"); setError("");
    try {
      setPrice(await api.price(selected, nowHours, risk, departCountry, arriveCountry));
      jumpTo("impact");
    }
    catch (e) { setError(e.message); } finally { setBusy(""); }
  }
  function jumpTo(nextTab) {
    setTab(nextTab);
    document.getElementById("details")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const dirty = result && (
    applied.events.join() !== selected.join() ||
    applied.risk !== risk ||
    applied.depart !== departCountry ||
    applied.arrive !== arriveCountry ||
    (selected.length && applied.now !== nowHours)
  );
  const ready = scenario && map && result;

  return (
    <>
      <Hero scenario={scenario} onJump={jumpTo} />
      <main id="mission" className="dashboard">
        <div className="dash-head">
          <div>
            <h2>Mission planner</h2>
            <p className="muted">
              {scenario ? "Test how storms, damaged runways, or closed airspace affect relief deliveries across southern Greece." : "Connecting to the planning engine…"}
            </p>
            {scenario && (
              <details className="sys-info">
                <summary>System info</summary>
                <span>
                  Data source: <strong className={scenario.source === "neo4j" ? "ok" : "warn"}>{scenario.source === "neo4j" ? "Neo4j Aura" : "local copy (Neo4j unreachable)"}</strong>
                  {" · "}{fmt(scenario.counts.legs)} legs across {scenario.counts.airspaces} airspaces · Weather: {scenario.wind}.
                </span>
              </details>
            )}
          </div>
          {result && (
            <p className="status">
              {applied.events.length ? `${applied.events.length} active problem${applied.events.length > 1 ? "s" : ""}` : "Normal day"}
              {applied.depart && ` · From ${countryLabel(applied.depart)}`}
              {applied.arrive && ` · To ${countryLabel(applied.arrive)}`}
              {" · "}Safety: {RISK_LABELS[applied.risk] || applied.risk}
            </p>
          )}
        </div>
        {error && <p className="error banner">{error}</p>}
        {!ready && !error && <p className="loading">Building the initial flight plan. This takes about 15 seconds…</p>}

        {ready && (
          <>
            <section className="board">
              <Disruptions scenario={scenario} selected={selected} setSelected={setSelected} nowHours={nowHours}
                setNowHours={setNowHours} onReplan={replan} onPrice={priceAll} busy={busy} dirty={dirty}
                risk={risk} setRisk={setRisk} departCountry={departCountry} setDepartCountry={setDepartCountry}
                arriveCountry={arriveCountry} setArriveCountry={setArriveCountry} />
              <MapView map={map} scenario={scenario} plan={result.plan} events={result.plan.events} labRoute={labRoute} weather={weather} />
              <Kpis plan={result.plan} baseline={result.baseline} scenario={scenario} />
            </section>

            <section id="details" className="details-wrap">
              <div className="tabs" role="tablist" aria-label="Mission details">
                {TABS.map((t) => (
                  <button key={t.id} type="button" role="tab" aria-selected={tab === t.id}
                    className={`tab-btn ${tab === t.id ? "on" : ""}`} onClick={() => setTab(t.id)}>
                    {t.label}
                  </button>
                ))}
              </div>

              {tab === "schedule" && (
                <section id="timeline" className="panel tab-panel">
                  <div className="panel-head">
                    <h2>Flight schedule (48 hours)</h2>
                    <div className="segmented small-seg" role="radiogroup" aria-label="Whose schedule">
                      {[["optimizer", "Smart plan"], ["rule", "Manual rule"]].map(([id, label]) => (
                        <label key={id} className={schedule === id ? "on" : ""}>
                          <input type="radio" name="schedule" checked={schedule === id} onChange={() => setSchedule(id)}
                            disabled={id === "rule" && !versus?.rule} />{label}
                        </label>
                      ))}
                    </div>
                  </div>
                  <p className="muted">Each bar is one round-trip flight: loading cargo, flying out, unloading, and returning to base within crew duty hours.</p>
                  <Timeline plan={schedule === "rule" && versus?.rule ? { ...versus.rule, id: "rule" } : result.plan} scenario={scenario}
                    nowHours={result.plan.now_hours} hasEvents={result.plan.events.length > 0} />
                </section>
              )}

              {tab === "analysts" && (
                <section id="analysts" className="panel tab-panel">
                  <h2>Ask an AI advisor</h2>
                  <p className="muted">Three advisors explain the current plan in plain language. Every number they quote comes directly from the computed plan.</p>
                  <Analysts planId={result.plan.id} analysts={analysts} />
                </section>
              )}

              {tab === "impact" && (
                <section id="impact" className="panel tab-panel stack">
                  <div>
                    <h2>Cost of each problem</h2>
                    <p className="muted">How many tonnes of relief can no longer arrive within 48 hours compared with a normal day.</p>
                    <PriceChart rows={price} onCompute={priceAll} hasSelection={selected.length > 0} busy={busy === "price"} />
                  </div>
                  <div>
                    <h2>Weather safety trade-off</h2>
                    <p className="muted">Compares how much aid gets delivered vs. how far crews fly in rough weather across the three safety levels (with no other disruptions).</p>
                    <WeatherPanel rows={riskCost} weather={weather} scenario={scenario} active={applied.risk} />
                  </div>
                </section>
              )}

              {tab === "graph" && (
                <section id="graph" className="panel tab-panel">
                  <GraphExplorer />
                </section>
              )}

              {tab === "lab" && (
                <section id="lab" className="panel tab-panel stack">
                  <div>
                    <h2>Smart plan vs. manual rule of thumb</h2>
                    <p className="muted">Compares the optimization solver against a simple manual rule that always dispatches the next free plane to the most urgent unmet need.</p>
                    <RuleComparison plan={result.plan} versus={versus} />
                  </div>
                  <div>
                    <h2>Route finder (algorithm comparison)</h2>
                    <p className="muted">Finds the fastest path between two airfields under current winds, disruptions, and your selected safety level.</p>
                    <RouteLab scenario={scenario} events={selected} risk={risk} onRoute={setLabRoute} />
                  </div>
                </section>
              )}
            </section>
          </>
        )}
        <footer className="foot">
          Fictional exercise for an operations research course. Airfields and runways from OurAirports, borders from Natural Earth,
          aircraft payload and range from published Airbus, OCCAR and USAF figures; fuel burn, ground times and stocks are assumptions.
        </footer>
      </main>
    </>
  );
}
