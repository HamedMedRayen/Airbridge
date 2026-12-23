import { useEffect, useState } from "react";
import { api, RISK_LABELS, countryLabel, fmt } from "./api.js";
import TopBar, { goTo, useView } from "./components/TopBar.jsx";
import HeroOverview from "./components/HeroOverview.jsx";
import MapView from "./components/MapView.jsx";
import Timeline from "./components/Timeline.jsx";
import Kpis from "./components/Kpis.jsx";
import Disruptions from "./components/Disruptions.jsx";
import Compare from "./components/Compare.jsx";
import RouteLab from "./components/RouteLab.jsx";
import Analysts from "./components/Analysts.jsx";
import WeatherPanel from "./components/WeatherPanel.jsx";
import RuleComparison from "./components/RuleComparison.jsx";
import GraphExplorer from "./components/GraphExplorer.jsx";
import Iris from "./components/Iris.jsx";
import HowToUse from "./components/HowToUse.jsx";
import Methods from "./components/Methods.jsx";
import Validation from "./components/Validation.jsx";
import { ImpactBanner, OverviewBanner } from "./components/PageBanner.jsx";
import { IrisIcon } from "./components/icons.jsx";
import useAdvisor from "./hooks/useAdvisor.js";

// One full-screen view at a time (see TopBar.jsx). Inactive views stay mounted but hidden, so forms, the graph and
// the advisors keep their state when you come back.
function View({ id, view, children, className = "" }) {
  return <div id={`view-${id}`} className={`view ${className}`} hidden={view !== id}>{children}</div>;
}

function ViewHead({ eyebrow, title, intro, children }) {
  return (
    <div className="view-head ab-viewhead">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h2>{title}</h2>
        {intro && <p className="muted">{intro}</p>}
      </div>
      {children}
    </div>
  );
}

// When the stage is wide enough, planner, map and results sit side by side (the map in its own column, never under
// a panel); otherwise the map goes on top and the panels stack under it. Measured on the stage itself, so a docked IRIS panel counts too.
const FLOAT_MIN = 1250; // below this the middle map column would be too narrow
function useStageWidth() {
  const [el, setEl] = useState(null);
  const [width, setWidth] = useState(1400);
  useEffect(() => {
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => { if (e.contentRect.width > 0) setWidth(e.contentRect.width); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width];
}
const PANEL_INSETS = { top: 20, left: 20, right: 20, bottom: 76 }; // the legend bar sits along the bottom
const STACKED_INSETS = { top: 8, left: 8, right: 8, bottom: 8 };

function statusText(applied) {
  return [
    applied.events.length ? `${applied.events.length} active problem${applied.events.length > 1 ? "s" : ""}` : "Normal day",
    applied.depart && `From ${countryLabel(applied.depart)}`,
    applied.arrive && `To ${countryLabel(applied.arrive)}`,
    `Safety: ${RISK_LABELS[applied.risk] || applied.risk}`,
  ].filter(Boolean).join(" · ");
}

// What actually differs between the two schedules, so switching the toggle never looks like it did nothing.
function ScheduleDiff({ plan, rule }) {
  if (!rule) return null;
  const key = (s) => `${s.tail}|${s.dest}|${s.start_h}`;
  const ruleKeys = new Set(rule.sorties.map(key));
  const moved = plan.sorties.filter((s) => !s.frozen && !ruleKeys.has(key(s))).length;
  const a = plan.metrics, b = rule.metrics;
  const sign = (d, unit) => `${d > 0 ? "+" : d < 0 ? "−" : "±"}${fmt(Math.abs(d))}${unit}`;
  return (
    <p className="small muted schedule-diff">
      {moved === 0 && a.score === b.score
        ? "Smart plan and manual rule give the same schedule here: so few flights are possible that both methods take the same decisions."
        : <>Smart plan vs. manual rule: {moved} of {plan.sorties.filter((s) => !s.frozen).length} flights differ (destination or time) ·
          {" "}{sign(a.delivered_t - b.delivered_t, " t")} delivered · {sign(a.medical_t - b.medical_t, " t")} medical ·
          {" "}{sign(a.score - b.score, "")} priority points. Use the toggle above to see each schedule.</>}
    </p>
  );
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
  const [labRoute, setLabRoute] = useState(null);
  const [busy, setBusy] = useState("plan");
  const [error, setError] = useState("");
  const [irisOpen, setIrisOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const advisor = useAdvisor(result?.plan.id);
  const view = useView();
  const [stageRef, stageWidth] = useStageWidth();
  const floating = stageWidth >= FLOAT_MIN;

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
      <a className="skip-link" href="#mission">Skip to the mission planner</a>
      <TopBar view={view} onHelp={() => setHelpOpen(true)} onIris={() => setIrisOpen(true)} />
      <div className="page">
        <View id="overview" view={view}>
          <OverviewBanner />
          <HeroOverview scenario={scenario} map={map} plan={result?.plan} baseline={result?.baseline} rulePlan={versus?.rule} status={status} busy={busy}
            schedule={schedule} setSchedule={setSchedule} ruleReady={!!versus?.rule} onStart={() => goTo("mission")} />
          <footer className="foot">
            Fictional exercise for an operations research course. Airfields and runways from OurAirports, borders from Natural Earth,
            aircraft payload and range from published Airbus, OCCAR and USAF figures; fuel burn, ground times and stocks are assumptions.
          </footer>
        </View>

        <View id="mission" view={view} className="view-mission">
          <main id="mission-main" className="mission" aria-labelledby="mission-title">
            <div className="mission-bar">
              <div>
                <p className="eyebrow">Mission</p>
                <h2 id="mission-title">Mission planner</h2>
              </div>
              <p className="muted mission-intro">
                {scenario ? "Test how storms, damaged runways, or closed airspace affect relief deliveries across southern Greece." : "Connecting to the planning engine…"}
              </p>
              <div className="mission-meta">
                {result && <p className="status"><span className={`live-dot ${busy === "plan" ? "busy" : ""}`} aria-hidden="true" />{status}</p>}
                {scenario && (
                  <details className="sys-info">
                    <summary>System info</summary>
                    <span>
                      {scenario.source === "neo4j" && <>Data source: <strong className="ok">Neo4j Aura</strong>{" · "}</>}
                      {fmt(scenario.counts.legs)} legs across {scenario.counts.airspaces} airspaces · Weather: {scenario.wind}.
                    </span>
                  </details>
                )}
              </div>
            </div>
            {error && <p className="error banner" role="alert">{error}</p>}
            {!ready && !error && <p className="loading">Building the initial flight plan. This takes about 15 seconds…</p>}
            {ready && (
              <div ref={stageRef} className={`mission-stage ${floating ? "floating" : "stacked"}`}>
                <section id="map" className="stage-map" aria-label="Map of airfields and routes">
                  <MapView map={map} scenario={scenario} plan={result.plan} events={result.plan.events} labRoute={labRoute} weather={weather}
                    insets={floating ? PANEL_INSETS : STACKED_INSETS} />
                </section>
                <section id="planner" className="glass-panel panel-left" aria-label="Mission planner controls">
                  <Disruptions scenario={scenario} selected={selected} setSelected={setSelected} nowHours={nowHours}
                    setNowHours={setNowHours} onReplan={replan} busy={busy} dirty={dirty}
                    risk={risk} setRisk={setRisk} departCountry={departCountry} setDepartCountry={setDepartCountry}
                    arriveCountry={arriveCountry} setArriveCountry={setArriveCountry} />
                </section>
                <section id="results" className="glass-panel panel-right" aria-label="Results of the current plan">
                  <Kpis plan={result.plan} baseline={result.baseline} scenario={scenario} riskCost={riskCost} />
                </section>
              </div>
            )}
          </main>
        </View>

        {ready && (
          <>
            <View id="schedule" view={view}>
              <ViewHead eyebrow="Schedule" title="Who flies when" intro="Every round trip of the next 48 hours, aircraft by aircraft." />
              <Card id="schedule" title="Flight schedule (48 hours)"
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
                <ScheduleDiff plan={result.plan} rule={versus?.rule} />
              </Card>
            </View>

            <View id="impact" view={view}>
              <ImpactBanner />
              <ViewHead eyebrow="Impact" title="Compare two scenarios"
                intro="Set up two versions of the mission, let the optimizer plan both, and see what changes for the people waiting for aid." />
              <Card id="impact" title="What if…?" className="impact-card">
                <Compare scenario={scenario} initial={applied} />
              </Card>
              <Card id="weather-tradeoff" title="Weather safety trade-off" className="impact-weather"
                intro="Compares how much aid gets delivered vs. how far crews fly in rough weather across the three safety levels (with no other disruptions).">
                <WeatherPanel rows={riskCost} weather={weather} scenario={scenario} active={applied.risk} />
              </Card>
            </View>

            <View id="lab" view={view}>
              <ViewHead eyebrow="Lab" title="Check the method"
                intro={<>The solver against a rule of thumb, the route finder, and the equations behind every number. The test against real weather has its own page: <a href="#validation">Validation</a>.</>} />
              <div className="grid-2">
                <Card id="lab" title="Smart plan vs. manual rule of thumb"
                  intro="Compares the optimization solver against a simple manual rule that always dispatches the next free plane to the most urgent unmet need.">
                  <RuleComparison plan={result.plan} versus={versus} />
                </Card>
                <Card id="routes" title="Route finder (algorithm comparison)"
                  intro="Finds the fastest path between two airfields under current winds, disruptions, and your selected safety level. The route also appears on the Mission map.">
                  <RouteLab scenario={scenario} events={selected} risk={risk} onRoute={setLabRoute} />
                </Card>
              </div>
              <Card id="methods" title="How every number is calculated"
                intro="The equations behind the weather score, the routes, the missions, the solver and each result figure, with the values used in this scenario.">
                <Methods scenario={scenario} />
              </Card>
            </View>

            <View id="validation" view={view}>
              <ViewHead eyebrow="Validation" title="Is the model right?"
                intro="A year of real airport weather reports against the forecast the engine plans with, then checks of the routes, the solver and the assumed numbers. The map shows each airfield's result and the current plan's flights." />
              <Validation scenario={scenario} map={map} plan={result.plan} />
            </View>

            <View id="advisors" view={view}>
              <Card id="advisors" eyebrow="IRIS · Intelligent Relief Insight System" title="Ask an AI advisor"
                intro="Three advisors explain the current plan in plain language. Every number they quote comes directly from the computed plan. The same conversation is in the “Ask IRIS” bubble."
                head={<button type="button" className="primary with-icon" onClick={() => setIrisOpen(true)}><IrisIcon width={18} height={18} />Open in IRIS</button>}>
                <Analysts analysts={analysts} advisor={advisor} />
              </Card>
            </View>

            <View id="graph" view={view}>
              <section id="graph" className="card" aria-label="Neo4j Bloom explorer">
                <GraphExplorer />
              </section>
            </View>
          </>
        )}
      </div>
      <Iris open={irisOpen} setOpen={setIrisOpen} analysts={analysts} advisor={advisor} ready={!!ready} />
      <HowToUse open={helpOpen} onClose={() => setHelpOpen(false)} />
    </>
  );
}
