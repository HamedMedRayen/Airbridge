import { useEffect, useState } from "react";
import { api, RISK_LABELS, countryLabel, fmt } from "./api.js";
import TopBar, { scrollToSection } from "./components/TopBar.jsx";
import HeroOverview from "./components/HeroOverview.jsx";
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
import Iris from "./components/Iris.jsx";
import HowToUse from "./components/HowToUse.jsx";
import { IrisIcon } from "./components/icons.jsx";
import useAdvisor from "./hooks/useAdvisor.js";

function statusText(applied) {
  return [
    applied.events.length ? `${applied.events.length} active problem${applied.events.length > 1 ? "s" : ""}` : "Normal day",
    applied.depart && `From ${countryLabel(applied.depart)}`,
    applied.arrive && `To ${countryLabel(applied.arrive)}`,
    `Safety: ${RISK_LABELS[applied.risk] || applied.risk}`,
  ].filter(Boolean).join(" · ");
}

function Card({ id, eyebrow, title, intro, children, className = "", head }) {
  return (
    <section id={id} className={`card ${className}`} aria-labelledby={title ? `${id}-title` : undefined}>
      {(eyebrow || title) && (
        <div className="card-head">
          <div>
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            {title && <h2 id={`${id}-title`}>{title}</h2>}
          </div>
          {head}
        </div>
      )}
      {intro && <p className="muted card-intro">{intro}</p>}
      {children}
    </section>
  );
}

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
  const [busy, setBusy] = useState("plan");
  const [error, setError] = useState("");
  const [irisOpen, setIrisOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const advisor = useAdvisor(result?.plan.id);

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
      scrollToSection("impact");
    }
    catch (e) { setError(e.message); } finally { setBusy(""); }
  }

  const dirty = Boolean(result && (
    applied.events.join() !== selected.join() ||
    applied.risk !== risk ||
    applied.depart !== departCountry ||
    applied.arrive !== arriveCountry ||
    (selected.length && applied.now !== nowHours)
  ));
  const ready = scenario && map && result;
  const status = statusText(applied);

  return (
    <>
      <a className="skip-link" href="#planner">Skip to the mission planner</a>
      <TopBar ready={!!ready} onHelp={() => setHelpOpen(true)} onIris={() => setIrisOpen(true)} />
      <div className="page">
        <HeroOverview scenario={scenario} plan={result?.plan} baseline={result?.baseline} status={status} busy={busy}
          schedule={schedule} setSchedule={setSchedule} ruleReady={!!versus?.rule} onStart={() => scrollToSection("planner")} />

        <main id="mission" className="dashboard">
          <div className="dash-head">
            <div>
              <p className="eyebrow">Mission</p>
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
            {result && <p className="status">{status}</p>}
          </div>
          {error && <p className="error banner" role="alert">{error}</p>}
          {!ready && !error && <p className="loading">Building the initial flight plan. This takes about 15 seconds…</p>}

          {ready && (
            <>
              <div className="board">
                <section id="planner" className="card card-tight" aria-label="Mission planner controls">
                  <Disruptions scenario={scenario} selected={selected} setSelected={setSelected} nowHours={nowHours}
                    setNowHours={setNowHours} onReplan={replan} onPrice={priceAll} busy={busy} dirty={dirty}
                    risk={risk} setRisk={setRisk} departCountry={departCountry} setDepartCountry={setDepartCountry}
                    arriveCountry={arriveCountry} setArriveCountry={setArriveCountry} />
                </section>
                <section id="map" className="card card-tight" aria-label="Map of airfields and routes">
                  <MapView map={map} scenario={scenario} plan={result.plan} events={result.plan.events} labRoute={labRoute} weather={weather} />
                </section>
                <section id="results" className="card card-tight" aria-label="Results of the current plan">
                  <Kpis plan={result.plan} baseline={result.baseline} scenario={scenario} />
                </section>
              </div>

              <Card id="schedule" eyebrow="Schedule" title="Flight schedule (48 hours)"
                intro="Each bar is one round-trip flight: loading cargo, flying out, unloading, and returning to base within crew duty hours."
                head={
                  <div className="segmented small-seg" role="radiogroup" aria-label="Whose schedule">
                    {[["optimizer", "Smart plan"], ["rule", "Manual rule"]].map(([id, label]) => (
                      <label key={id} className={schedule === id ? "on" : ""}>
                        <input type="radio" name="schedule" checked={schedule === id} onChange={() => setSchedule(id)}
                          disabled={id === "rule" && !versus?.rule} />{label}
                      </label>
                    ))}
                  </div>
                }>
                <Timeline plan={schedule === "rule" && versus?.rule ? { ...versus.rule, id: "rule" } : result.plan} scenario={scenario}
                  nowHours={result.plan.now_hours} hasEvents={result.plan.events.length > 0} />
              </Card>

              <div className="grid-2 impact-row">
                <Card id="impact" eyebrow="Impact" title="Cost of each problem"
                  intro="How many tonnes of relief can no longer arrive within 48 hours compared with a normal day.">
                  <PriceChart rows={price} onCompute={priceAll} hasSelection={selected.length > 0} busy={busy === "price"} />
                </Card>
                <Card id="weather-tradeoff" eyebrow="Impact" title="Weather safety trade-off"
                  intro="Compares how much aid gets delivered vs. how far crews fly in rough weather across the three safety levels (with no other disruptions).">
                  <WeatherPanel rows={riskCost} weather={weather} scenario={scenario} active={applied.risk} />
                </Card>
              </div>

              <div className="grid-2">
                <Card id="lab" eyebrow="Lab" title="Smart plan vs. manual rule of thumb"
                  intro="Compares the optimization solver against a simple manual rule that always dispatches the next free plane to the most urgent unmet need.">
                  <RuleComparison plan={result.plan} versus={versus} />
                </Card>
                <Card id="routes" eyebrow="Lab" title="Route finder (algorithm comparison)"
                  intro="Finds the fastest path between two airfields under current winds, disruptions, and your selected safety level.">
                  <RouteLab scenario={scenario} events={selected} risk={risk} onRoute={setLabRoute} />
                </Card>
              </div>

              <Card id="advisors" eyebrow="IRIS · Intelligent Relief Insight System" title="Ask an AI advisor"
                intro="Three advisors explain the current plan in plain language. Every number they quote comes directly from the computed plan. The same conversation is in the “Ask IRIS” bubble."
                head={<button type="button" className="primary with-icon" onClick={() => setIrisOpen(true)}><IrisIcon width={18} height={18} />Open in IRIS</button>}>
                <Analysts analysts={analysts} advisor={advisor} />
              </Card>

              <section id="graph" className="card" aria-label="Neo4j Bloom explorer">
                <GraphExplorer />
              </section>
            </>
          )}
          <footer className="foot">
            Fictional exercise for an operations research course. Airfields and runways from OurAirports, borders from Natural Earth,
            aircraft payload and range from published Airbus, OCCAR and USAF figures; fuel burn, ground times and stocks are assumptions.
          </footer>
        </main>
      </div>
      <Iris open={irisOpen} setOpen={setIrisOpen} analysts={analysts} advisor={advisor} ready={!!ready} />
      <HowToUse open={helpOpen} onClose={() => setHelpOpen(false)} />
    </>
  );
}
