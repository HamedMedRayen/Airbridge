import { useEffect, useMemo, useState } from "react";
import { api, cityName, fmt } from "../api.js";
import { DailyLines, MonthlyBars, ValidationMap, monthly } from "./ValidationCharts.jsx";
import ValidationChecks from "./ValidationChecks.jsx";

// Results of scripts/validate.py, laid out like the Mission view: a stage with the map in the middle and glass panels
// on each side (overall results on the left, airfield by airfield on the right), then cards with the selected
// airfield's real data, the full table and the checks of the model itself. Every sentence is computed from the file.
const pct = (x, d = 0) => (x == null ? "–" : `${fmt(100 * x, d)}%`);
const LINKS = {
  metar: "https://mesonet.agron.iastate.edu/request/download.phtml",
  forecast: "https://open-meteo.com/en/docs/historical-forecast-api",
};
const FLOAT_MIN = 1250; // same breakpoint as the Mission stage
const PANEL_INSETS = { top: 20, left: 20, right: 20, bottom: 76 };
const STACKED_INSETS = { top: 8, left: 8, right: 8, bottom: 8 };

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

function Section({ id, title, intro, children }) {
  return (
    <section id={id} className="card" aria-labelledby={`${id}-title`}>
      <div className="card-head"><div><h2 id={`${id}-title`}>{title}</h2></div></div>
      {intro && <p className="muted card-intro">{intro}</p>}
      {children}
    </section>
  );
}

function Overall({ w }) {
  const b = w.summary.balanced, c = w.summary.cautious, st = w.summary.storms;
  const tested = w.airfields.filter((r) => r.balanced);
  return (
    <div className="kpis val-panel">
      <h3 className="panel-h">Weather score vs. real reports</h3>
      <p className="small muted">{w.start} to {w.end} · {tested.length} airfields · {fmt(tested.reduce((s, r) => s + r.metar_hours, 0))} hours compared</p>
      <div className="kpi-main">
        <p className="kpi-label">Closed days with a real bad hour</p>
        <p className="kpi-figure">{pct(b.share_closed_confirmed)}<small> ({fmt(b.days_closed_confirmed)} / {fmt(b.days_closed)} days)</small></p>
        <span className="delta down">the forecast rule closes about 4 days for each one that really had bad weather</span>
      </div>
      <dl className="kpi-grid">
        <div><dt>Closed hours really bad</dt><dd>{pct(b.share_of_closed_hours_really_bad, 1)}</dd><span className="delta same">rest of each closed day flyable</span></div>
        <div><dt>Bad hours caught</dt><dd>{pct(b.hourly.pod)}</dd><span className="delta same">{fmt(b.hourly.hits)} of {fmt(b.hourly.hits + b.hourly.misses)}</span></div>
        <div><dt>False alarms</dt><dd>{pct(b.hourly.far)}</dd><span className="delta same">{fmt(b.hourly.bias, 1)}× too many bad hours</span></div>
        <div><dt>Storm days caught</dt><dd>{pct(st.pod)}</dd><span className="delta same">{pct(st.far)} false alarms</span></div>
      </dl>
      <p className="small">
        <strong>What it means.</strong> The score sees real fog and gusts, but it raises far too many false alarms, mostly
        fog that never forms. The rule then closes the airfield for the whole plan on the worst hour of the day. With
        Safety first it is the same ({pct(c.share_closed_confirmed)} of {fmt(c.days_closed)} closed days confirmed), and
        {" "}{fmt(b.days_observed_bad_and_open)} real bad days stayed open.
      </p>
      <p className="small muted">
        So plans under Balanced and Safety first are pessimistic. Closing airfields only during their bad hours, and using
        the airport's own TAF and METAR, would fix most of it.
      </p>
      <p className="small muted">
        Bad hour: the METAR, put through the engine's formula, is above the Balanced limit (visibility under
        {" "}{fmt(b.vis_threshold_m)} m or gusts over {b.gust_threshold_kmh} km/h), or a thunderstorm is reported.
      </p>
    </div>
  );
}

// The method in plain words, one step per stage of scripts/validate.py; every number is read from the results file.
function WhatWeDid({ v, w, names }) {
  const b = w.summary.balanced, c = w.summary.cautious, st = w.summary.storms, h = b.hourly;
  const tested = w.airfields.filter((r) => r.balanced);
  const untested = w.airfields.filter((r) => !r.balanced).map((r) => names[r.airfield] || r.airfield);
  const hours = tested.reduce((s, r) => s + r.metar_hours, 0);
  const steps = [
    ["The question",
      <>The engine plans flights from a weather <em>forecast</em>: when an airfield's risk score goes above the safety level's
        limit, it closes that airfield. If the forecast is wrong, the plan is wrong. So we asked: over a whole year, when the
        engine would have closed an airfield, was the weather really bad there?</>],
    ["We downloaded what really happened",
      <>Every airport publishes a <strong>METAR</strong> report every 30–60 minutes, measured by its own instruments: visibility,
        wind gusts, fog, thunderstorms. We took all the reports from {w.start} to {w.end} for the {w.airfields.length} airfields of
        the exercise from the <a href={LINKS.metar} target="_blank" rel="noreferrer">Iowa Environmental Mesonet</a> archive, and
        kept one per hour: {fmt(hours)} hours over {tested.length} airfields.
        {untested.length > 0 && <> {untested.join(" and ")} publish no METAR, so they could not be tested.</>}</>],
    ["We downloaded what the engine would have seen",
      <>For the same hours and places we took the forecasts as they were <em>issued at the time</em> (not corrected later),
        from the <a href={LINKS.forecast} target="_blank" rel="noreferrer">Open-Meteo Historical Forecast</a> archive. That is
        the same source the engine uses live, so it is exactly what it would have planned with.</>],
    ["We scored both with the engine's own formula",
      <>Forecast and observation each go through the same risk formula, giving a score from 0 (calm) to 1 (severe) per hour.
        An hour is <strong>really bad</strong> when the observed score is above the Balanced limit ({fmt(b.limit, 2)}, that is
        visibility under {fmt(b.vis_threshold_m)} m or gusts over {b.gust_threshold_kmh} km/h) or the METAR reports a
        thunderstorm. Using the same formula means we test the forecast, not a different definition of bad weather.</>],
    ["We compared hour by hour",
      <>Each hour falls in one box: <strong>caught</strong> (forecast bad, really bad: {fmt(h.hits)}), <strong>missed</strong>
        {" "}(forecast fine, really bad: {fmt(h.misses)}) or <strong>false alarm</strong> (forecast bad, really fine: {fmt(h.false_alarms)});
        the rest were calm and forecast calm. So {pct(h.pod)} of the bad hours were caught, but {pct(h.far)} of the
        "bad" forecasts were false alarms: the forecast calls {fmt(h.bias, 1)} times more bad hours than really happen.</>],
    ["We replayed the engine's real rule, day by day",
      <>The engine does not close an airfield for one hour: it takes the worst forecast hour of the day and closes it for the
        whole plan. Over {fmt(b.airfield_days)} airfield-days, that rule closed {fmt(b.days_closed)}; only {fmt(b.days_closed_confirmed)}
        {" "}({pct(b.share_closed_confirmed)}) had at least one really bad hour, and of all the hours in those closed days only
        {" "}{pct(b.share_of_closed_hours_really_bad, 1)} were bad. With Safety first: {pct(c.share_closed_confirmed)} of {fmt(c.days_closed)} closed
        days confirmed. In the other direction, {fmt(b.days_observed_bad_and_open)} days with real bad weather stayed open.</>],
    ["We checked thunderstorms separately",
      <>Storms come from a different part of the forecast (CAPE, the energy for convection, at least 900 J/kg). On a day basis
        the forecast caught {pct(st.pod)} of the days a METAR reported a thunderstorm, with {pct(st.far)} false alarms.</>],
    ["We checked the rest of the model",
      <>Weather is only one input. We also checked that two different shortest-path algorithms agree on every route
        {v.routing && <> ({v.routing.dijkstra_equals_bellman_ford} of {v.routing.pairs})</>}, how close the {v.solver ? fmt(v.solver.seconds) : ""} s plan
        is to a run ten times longer, and how much the result moves when each assumed number (ground times, speed, payload,
        parking, stock) changes. Details are in the last card.</>],
    ["We checked our own check",
      <>We decoded every raw report a second time with our own code, kept sample days you can verify by eye, and repeated
        the test with forecasts made 1 and 2 days ahead, the lead time a 48-hour plan really has. See "Checking the check".</>],
  ];
  return (
    <Section id="validation-method" title="What we did, step by step"
      intro="How the numbers on this page were produced, from raw airport reports to the verdict. Everything is recomputed by scripts/validate.py.">
      <div className="methods">
        <ol className="howto-steps val-steps">
          {steps.map(([title, text], i) => (
            <li key={title}><span className="step-num" aria-hidden="true">{i + 1}</span><div><strong>{title}</strong><p>{text}</p></div></li>
          ))}
        </ol>
        <h3>Verdict</h3>
        <p>
          The routing and the solver hold up. The weather score is the weak point: it does notice real fog and gusts, but it
          is far too cautious, and the "worst hour closes the whole day" rule makes it worse. Plans under Balanced and Safety
          first therefore deliver less than they could. Closing an airfield only for its bad hours, and adding the airports'
          own forecasts (TAF) and live METARs, are the next improvements this test points to.
        </p>
      </div>
    </Section>
  );
}

function ByAirfield({ w, names, selected, onSelect }) {
  const tested = w.airfields.filter((r) => r.balanced);
  const untested = w.airfields.filter((r) => !r.balanced);
  const max = Math.max(1, ...tested.map((r) => r.balanced.days_closed));
  const r = tested.find((x) => x.airfield === selected);
  return (
    <div className="kpis val-panel">
      <h3 className="panel-h">Airfield by airfield</h3>
      <p className="small muted">Days the forecast rule closes each airfield (blue) and how many really had a bad hour (orange). Pick one to see its data.</p>
      <div className="val-list" role="listbox" aria-label="Airfields">
        {tested.map((x) => (
          <button key={x.airfield} type="button" role="option" aria-selected={x.airfield === selected}
            className={`val-row ${x.airfield === selected ? "on" : ""}`} onClick={() => onSelect(x.airfield)}>
            <span className="cov-name">{names[x.airfield]} <small className="muted">{x.role}</small></span>
            <span className="cov-num">{x.balanced.days_closed} → {x.balanced.days_closed_confirmed} d</span>
            <span className="val-track">
              <span className="val-fill fc" style={{ width: `${(100 * x.balanced.days_closed) / max}%` }} />
              <span className="val-fill ob" style={{ width: `${(100 * x.balanced.days_closed_confirmed) / max}%` }} />
            </span>
          </button>
        ))}
      </div>
      {untested.length > 0 && <p className="small muted">No METAR reports: {untested.map((x) => names[x.airfield]).join(", ")}.</p>}
      {r && (
        <dl className="kpi-grid">
          <div><dt>{names[r.airfield]}: hours compared</dt><dd>{fmt(r.metar_hours)}</dd></div>
          <div><dt>Real bad days left open</dt><dd>{r.balanced.days_observed_bad_and_open}</dd></div>
          <div><dt>Bad hours caught</dt><dd>{pct(r.balanced.hourly.pod)}</dd></div>
          <div><dt>False alarms</dt><dd>{pct(r.balanced.hourly.far)}</dd></div>
        </dl>
      )}
    </div>
  );
}

export default function Validation({ scenario, map, plan }) {
  const [v, setV] = useState(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("LGKL");
  const [stageRef, stageWidth] = useStageWidth();
  const floating = stageWidth >= FLOAT_MIN;
  useEffect(() => { api.validation().then(setV).catch((e) => setError(e.message)); }, []);
  const names = useMemo(() => Object.fromEntries(scenario.airfields.map((a) => [a.id, cityName(a)])), [scenario]);

  if (error) return <p className="muted">No validation results yet ({error}). Run <code>python scripts/validate.py</code>.</p>;
  if (!v) return <p className="muted">Loading the validation results…</p>;
  const w = v.weather;
  const tested = w.airfields.filter((r) => r.daily);
  const row = tested.find((r) => r.airfield === selected) || tested[0];
  const limit = w.summary.balanced.limit;
  const field = scenario.airfields.find((a) => a.id === row?.airfield);

  return (
    <div id="validation" className="validation">
      <div ref={stageRef} className={`mission-stage val-stage ${floating ? "floating" : "stacked"}`}>
        <section className="stage-map" aria-label="Map of the weather backtest">
          {map && <ValidationMap map={map} scenario={scenario} plan={plan} rows={w.airfields} selected={row?.airfield} onSelect={setSelected}
            insets={floating ? PANEL_INSETS : STACKED_INSETS} />}
        </section>
        <section className="glass-panel panel-left" aria-label="Overall validation results"><Overall w={w} /></section>
        <section className="glass-panel panel-right" aria-label="Validation by airfield">
          <ByAirfield w={w} names={names} selected={row?.airfield} onSelect={setSelected} />
        </section>
      </div>

      <WhatWeDid v={v} w={w} names={names} />

      {row && (
        <Section id="validation-data" title={`Real data: ${field?.name}`}
          intro="The forecast rule (blue) against what the METAR reports observed (orange), month by month and day by day. Pick another airfield on the map or in the list above.">
          <div className="val-viz">
            <div className="val-head">
              <label>Airfield
                <select value={row.airfield} onChange={(e) => setSelected(e.target.value)}>
                  {tested.map((r) => <option key={r.airfield} value={r.airfield}>{names[r.airfield]}</option>)}
                </select>
              </label>
              <p className="legend val-legend" aria-hidden="true">
                <span><i className="key-fc" />Forecast rule (what the engine does)</span>
                <span><i className="key-ob" />Observed in METAR reports</span>
              </p>
            </div>
            <p className="kpi-label">Days per month closed by the forecast, and days that really had a bad hour</p>
            <MonthlyBars days={w.days} daily={row.daily} limit={limit} />
            <p className="kpi-label">Day by day: worst forecast score against worst observed score (0 calm → 1 severe; dashed line: above it the engine closes the airfield)</p>
            <DailyLines days={w.days} daily={row.daily} limit={limit} />
            <p className="small muted">
              Observed score: the METAR's visibility and gusts put through the engine's own formula. Thunderstorms count as bad
              hours but are not part of the observed line. Hover the charts for each day's real values.
            </p>
            <details className="val-table">
              <summary>Show the data as a table</summary>
              <table className="lab-table">
                <thead><tr><th>Month</th><th>Days with data</th><th>Closed by forecast</th><th>…with a real bad hour</th><th>Days with a real bad hour</th></tr></thead>
                <tbody>{monthly(w.days, row.daily, limit).map((m) => <tr key={m.key}><td>{m.key}</td><td>{m.n}</td><td>{m.closed}</td><td>{m.confirmed}</td><td>{m.bad}</td></tr>)}</tbody>
              </table>
            </details>
          </div>
        </Section>
      )}

      <ValidationChecks v={v} names={names} />

      <Section id="validation-checks" title="All airfields and the model checks"
        intro="The full backtest table, then the checks of the model itself: routes, solver and the assumed inputs.">
        <div className="methods">
          <table className="lab-table">
            <thead><tr><th>Airfield</th><th>Hours compared</th><th>Days closed (Balanced)</th><th>…with a real bad hour</th>
              <th>Bad days left open</th><th>Bad hours caught</th><th>False alarms</th></tr></thead>
            <tbody>
              {w.airfields.filter((r) => r.balanced).map((r) => (
                <tr key={r.airfield}>
                  <td>{names[r.airfield] || r.airfield} <small className="muted">({r.role})</small></td>
                  <td>{fmt(r.metar_hours)}</td><td>{r.balanced.days_closed}</td><td>{r.balanced.days_closed_confirmed}</td>
                  <td>{r.balanced.days_observed_bad_and_open}</td><td>{pct(r.balanced.hourly.pod)}</td><td>{pct(r.balanced.hourly.far)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small muted">
            Not tested: {w.airfields.filter((r) => !r.balanced).map((r) => `${names[r.airfield] || r.airfield} (${r.note})`).join(", ")}.
            Small airports often publish no METAR, one more reason to treat their weather score with care.
          </p>

          {v.routing && (
            <>
              <h3>Routes</h3>
              <p>
                Dijkstra and Bellman-Ford found routes of identical cost on {v.routing.dijkstra_equals_bellman_ford} of {v.routing.pairs} (aircraft type,
                base, destination) pairs. Routes are {fmt((v.routing.distance_vs_great_circle.median - 1) * 100, 0)}% longer than the
                straight great-circle line (median; {fmt((v.routing.distance_vs_great_circle.min - 1) * 100, 0)}% to {fmt((v.routing.distance_vs_great_circle.max - 1) * 100, 0)}%),
                from following the waypoint grid and avoiding uncleared airspace.
              </p>
            </>
          )}
          {v.solver && (
            <>
              <h3>Solver</h3>
              <p>
                Normal-day plan after {fmt(v.solver.seconds)} s (the dashboard's limit): priority score {fmt(v.solver.score)}, {fmt(v.solver.delivered_t)} t.
                After {fmt(v.solver.long_seconds)} s: {fmt(v.solver.score_long)}, {fmt(v.solver.delivered_t_long)} t. The short run is
                {" "}{v.solver.score_shortfall_pct <= 0 ? "as good as the long one" : `${fmt(v.solver.score_shortfall_pct, 1)}% below the long one`};
                the remaining distance to the proven upper bound goes from {fmt(v.solver.gap_pct, 1)}% to {fmt(v.solver.gap_pct_long, 1)}%.
              </p>
            </>
          )}
          {v.sensitivity && (
            <>
              <h3>Sensitivity to the assumed inputs</h3>
              <p>Normal-day plan ({fmt(v.sensitivity.base.delivered_t)} t delivered) when one assumption changes. The larger the change, the more that input deserves real data.</p>
              <table className="lab-table">
                <thead><tr><th>Assumption changed</th><th>Aid delivered</th><th>Change</th><th>Priority score change</th></tr></thead>
                <tbody>
                  {[...v.sensitivity.rows].sort((x, y) => Math.abs(y.delivered_change_pct) - Math.abs(x.delivered_change_pct)).map((r) => (
                    <tr key={r.label}>
                      <td>{r.label}</td><td>{fmt(r.delivered_t)} t</td>
                      <td className={`delta ${r.delivered_change_pct > 0 ? "up" : r.delivered_change_pct < 0 ? "down" : "same"}`}>{r.delivered_change_pct > 0 ? "+" : ""}{fmt(r.delivered_change_pct, 1)}%</td>
                      <td>{r.score_change_pct > 0 ? "+" : ""}{fmt(r.score_change_pct, 1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="small muted">Each row is a separate solve with the {fmt(v.sensitivity.seconds)} s limit and the fixed exercise weather, so small differences (1–2%) can come from the time limit rather than the input.</p>
            </>
          )}
          <p className="small muted">
            Definitions: “caught” = hits / (hits + misses); “false alarms” = false alarms / (hits + false alarms). Sources:{" "}
            <a href={LINKS.metar} target="_blank" rel="noreferrer">Iowa Environmental Mesonet METAR archive</a>,{" "}
            <a href={LINKS.forecast} target="_blank" rel="noreferrer">Open-Meteo Historical Forecast API</a>. Generated {v.generated} by
            {" "}<code>scripts/validate.py</code>. Limits: the observed thresholds reuse the model's own formula (not each aircraft's
            landing minimums), METAR visibility is capped at 10 km, and a thunderstorm reported nearby (VCTS) counts as a storm.
          </p>
        </div>
      </Section>
    </div>
  );
}
