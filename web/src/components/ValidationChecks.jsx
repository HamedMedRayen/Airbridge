import { useState } from "react";
import { fmt } from "../api.js";

// "Checking the check": the tests of the validation itself, from scripts/validate.py (steps 6 to 8).
// Our own METAR decoder against the archive's numbers, sample days to verify by hand, and the forecast issued earlier.
const pct = (x, d = 0) => (x == null ? "–" : `${fmt(100 * x, d)}%`);
const share = (a, b, d = 1) => (b ? pct(a / b, d) : "–");
const KINDS = { confirmed: "Closed, really bad", false_alarm: "Closed, false alarm", missed: "Open, really bad" };
const LEADS = {
  archive: "Archive (the test above)",
  0: "Same-day run (0–23 h ahead)",
  1: "1 day ahead (24–47 h)",
  2: "2 days ahead (48–71 h)",
};

function Decoder({ d }) {
  return (
    <>
      <h3>1. We decoded every report a second time</h3>
      <p>
        The archive gives each METAR as raw text and as numbers it decoded itself. Our numbers come from the archive, so a
        mistake there, or in our unit conversions (visibility in miles, wind in knots), would go unseen. We therefore wrote
        our own decoder, which reads the raw text directly, and compared the two on all {fmt(d.reports)} reports.
      </p>
      <dl className="kpi-grid val-check-grid">
        <div><dt>Visibility agrees</dt><dd>{share(d.vis_same, d.vis_both)}</dd><span className="delta same">{fmt(d.vis_same)} of {fmt(d.vis_both)} reports</span></div>
        <div><dt>Wind / gusts agree</dt><dd>{share(d.wind_same, d.wind_both)}</dd><span className="delta same">within 1 kt</span></div>
        <div><dt>Thunderstorm agrees</dt><dd>{share(d.ts_same, d.reports)}</dd><span className="delta same">reported or not</span></div>
        <div><dt>Same bad / fine verdict</dt><dd>{share(d.hours_same_verdict, d.hours, 2)}</dd><span className="delta same">{fmt(d.hours - d.hours_same_verdict)} of {fmt(d.hours)} hours differ</span></div>
      </dl>
      <p className="small">
        <strong>What it shows.</strong> The archive's numbers and our units are right: the two decoders give a different bad
        / fine verdict in {fmt(d.hours - d.hours_same_verdict)} of {fmt(d.hours)} hours. The rare differences are a thunderstorm
        that has already ended (RETS) or one nearby (VCTS) coded differently, and corrected reports.
      </p>
      {d.examples?.length > 0 && (
        <details className="val-table">
          <summary>Show reports where the two decoders disagree</summary>
          <table className="lab-table">
            <thead><tr><th>Raw METAR</th><th>Archive</th><th>Our decoder</th></tr></thead>
            <tbody>{d.examples.map((e) => (
              <tr key={e.raw}><td><code className="metar">{e.raw}</code></td>
                <td>{fmt(e.archive.vis_m)} m · {fmt(e.archive.wind_kt)} kt{e.archive.ts ? " · TS" : ""}</td>
                <td>{fmt(e.decoded.vis_m)} m · {fmt(e.decoded.wind_kt)} kt{e.decoded.ts ? " · TS" : ""}</td></tr>
            ))}</tbody>
          </table>
        </details>
      )}
    </>
  );
}

function HandCheck({ samples, names }) {
  const [kind, setKind] = useState(samples[0]?.kind);
  const s = samples.find((x) => x.kind === kind) || samples[0];
  if (!s) return null;
  return (
    <>
      <h3>2. Check it yourself: three days, hour by hour</h3>
      <p>
        One day of each kind, with the real reports next to the scores computed from them. A bad hour (orange) is an
        observed score above {fmt(s.limit, 2)} or a thunderstorm. The engine closes the airfield for the day if any
        forecast score is above {fmt(s.limit, 2)} (blue).
      </p>
      <div className="segmented val-seg" role="radiogroup" aria-label="Sample day">
        {samples.map((x) => (
          <label key={x.kind} className={x.kind === s.kind ? "on" : ""}>
            <input type="radio" name="val-sample" checked={x.kind === s.kind} onChange={() => setKind(x.kind)} />{KINDS[x.kind]}
          </label>
        ))}
      </div>
      <p className="small"><strong>{names[s.airfield] || s.airfield}, {s.day}.</strong> {s.why} Forecast verdict: {s.closed ? "closed" : "open"};
        {" "}{s.bad_hours} really bad hour{s.bad_hours === 1 ? "" : "s"} in the reports.</p>
      <div className="val-hours">
        <table className="lab-table">
          <thead><tr><th>Hour (UTC)</th><th>Raw METAR</th><th>Visibility</th><th>Gust or wind</th><th>Observed score</th>
            <th>Forecast visibility / gust</th><th>Forecast score</th></tr></thead>
          <tbody>{s.hours.map((h) => (
            <tr key={h.hour}>
              <td>{h.hour}:00</td>
              <td>{h.raw.map((r) => <code key={r} className="metar">{r}</code>)}</td>
              <td>{h.vis_m == null ? "–" : `${fmt(h.vis_m)} m`}</td>
              <td>{h.gust_kmh == null ? "–" : `${fmt(h.gust_kmh)} km/h`}{h.ts ? " · storm" : ""}</td>
              <td className={h.ob_bad ? "val-bad ob" : ""}>{fmt(h.ob, 2)}</td>
              <td>{fmt(h.fc_vis_m)} m / {fmt(h.fc_gust_kmh)} km/h</td>
              <td className={h.fc_bad ? "val-bad fc" : ""}>{fmt(h.fc, 2)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="small muted">
        To verify: in the raw text, the 4-digit group after the wind is the visibility in metres (9999 or CAVOK = 10 km or
        more). The archive stores visibility in statute miles, so 4000 in the text appears as 4,007 m. In a wind group such as 34025G38KT, 25 kt is the mean wind and 38 kt the gust (1 kt = 1.852 km/h).
        TS means a thunderstorm. The scores use the formula in Lab → How every number is calculated.
      </p>
    </>
  );
}

function LeadTime({ lt }) {
  const rows = lt.rows;
  const by = Object.fromEntries(rows.map((r) => [r.lead, r]));
  const a = by.archive, two = by["2"];
  return (
    <>
      <h3>3. The forecast made 1 and 2 days earlier</h3>
      <p>
        The archive used above keeps, for each hour, the latest forecast, made only a few hours ahead. A 48-hour plan
        relies on forecasts made up to 2 days before. We repeated the test with the {lt.model.replace("_", "-").toUpperCase()} model's
        00 UTC runs issued on the day, 1 day before and 2 days before. Open-Meteo keeps them from {lt.first_run} ({fmt(lt.runs_kept)} runs).
        All rows use the same {fmt(a.airfield_days)} airfield-days, so the only difference is how early the forecast was made.
      </p>
      <table className="lab-table">
        <thead><tr><th>Forecast used</th><th>Bad hours caught</th><th>False alarms</th><th>Days closed</th><th>…with a real bad hour</th><th>Real bad days left open</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.lead}>
            <td>{LEADS[r.lead]}</td><td>{pct(r.hourly.pod)}</td><td>{pct(r.hourly.far)}</td><td>{fmt(r.days_closed)}</td>
            <td>{fmt(r.days_closed_confirmed)} ({pct(r.share_closed_confirmed)})</td>
            <td>{fmt(r.days_observed_bad_and_open)} of {fmt(r.days_observed_bad)}</td>
          </tr>
        ))}</tbody>
      </table>
      {a && two && (() => {
        const bad = a.hourly.hits + a.hourly.misses;
        const close = Math.abs(two.hourly.pod - a.hourly.pod) < 0.05 && Math.abs(two.share_closed_confirmed - a.share_closed_confirmed) < 0.05;
        return (
          <p className="small">
            <strong>What it shows.</strong> Made 2 days ahead, the forecast catches {pct(two.hourly.pod)} of the bad hours
            (archive: {pct(a.hourly.pod)}), and {pct(two.share_closed_confirmed)} of the days it closes really had bad
            weather (archive: {pct(a.share_closed_confirmed)}).{" "}
            {close
              ? "About the same: the forecast's weakness is not the lead time. Even made a few hours ahead it raises mostly false alarms, so the conclusions of the year-long test hold for a 48-hour plan."
              : two.hourly.pod < a.hourly.pod
                ? "The earlier forecast is clearly worse, so the year-long figures flatter the forecast a 48-hour plan really relies on."
                : "The earlier forecast is not worse, so the year-long figures are not flattered by the short lead time."}
            {" "}These days hold only {fmt(bad)} really bad hours, so differences of a few points between rows are within chance.
            They also run from April, mostly the summer months with less fog, which is why every row catches fewer bad hours
            than the year-long test.
          </p>
        );
      })()}
    </>
  );
}

export default function ValidationChecks({ v, names }) {
  const d = v.weather.decoder, samples = v.weather.samples || [], lt = v.lead_time;
  if (!d && !samples.length && !lt) return null;
  return (
    <section id="validation-selfcheck" className="card" aria-labelledby="validation-selfcheck-title">
      <div className="card-head"><div><h2 id="validation-selfcheck-title">Checking the check</h2></div></div>
      <p className="muted card-intro">
        A validation is only as good as its own code and data. Three tests of the test itself: the decoding of the real
        reports, days you can verify by eye, and the forecast lead time.
      </p>
      <div className="methods">
        {d && <Decoder d={d} />}
        {samples.length > 0 && <HandCheck samples={samples} names={names} />}
        {lt?.rows?.length > 0 && <LeadTime lt={lt} />}
        <p className="small muted">
          Known limits that remain: a METAR measures one runway while the forecast covers a grid square several km wide;
          "bad" uses the model's own thresholds, not each aircraft's landing minimums; one year of data, and two airfields
          without reports. These checks are re-run, and automatic tests with known answers check the decoder, every time
          {" "}<code>scripts/validate.py</code> and <code>pytest</code> run.
        </p>
      </div>
    </section>
  );
}
