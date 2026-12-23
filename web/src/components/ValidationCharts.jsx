import { useEffect, useMemo, useRef, useState } from "react";
import { geoMercator, geoPath, geoGraticule10 } from "d3-geo";
import { cityName, fmt } from "../api.js";
import { Flights } from "./MapView.jsx";
import usePrefersReducedMotion from "../hooks/usePrefersReducedMotion.js";

// The real data behind the validation. Blue = what the engine's forecast-based rule does, orange = what the METAR
// reports observed. Colours come from --val-fc / --val-ob (validated pair, see styles.css).
const FRAME = { type: "Feature", geometry: { type: "Polygon", coordinates: [[[3.5, 33.9], [3.5, 44.8], [28.5, 44.8], [28.5, 33.9], [3.5, 33.9]]] } };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// label placement in the crowded Aegean: [anchor, vertical shift of the two lines]; "below" centres them under the mark
const LABEL = { LGEL: ["end", -14], LGAV: ["start", -12], LGKC: ["end", 20], LGKL: ["end", -6], LGSA: ["end", 30],
  LGIR: ["below", 0], LGML: ["start", -10], LGST: ["start", -14], LMML: ["end", 0] };
const LABEL_COMPACT = { LGEL: ["end", -10], LGAV: ["start", -10], LGKC: ["end", 12], LGKL: ["end", 22], LGSA: ["end", 18],
  LGIR: ["below", 0], LGML: ["start", -4], LGST: ["above", 0], LMML: ["end", 0], LICZ: ["start", 0] };
const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };

// Same look as the Mission map (sea, graticule, cleared countries, labels, glass legend bar); it fills its container.
export function ValidationMap({ map, scenario, plan, rows, selected, onSelect, insets = NO_INSETS }) {
  const reduced = usePrefersReducedMotion();
  const box = useRef(null);
  const [size, setSize] = useState({ w: 880, h: 560 });
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      if (width > 50 && height > 50) setSize({ w: Math.round(width), h: Math.round(height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { w: W, h: H } = size;
  const { top, right, bottom, left } = insets;
  const projection = useMemo(() => geoMercator().fitExtent([[left + 16, top + 16], [W - right - 16, H - bottom - 16]], FRAME),
    [W, H, top, right, bottom, left]);
  const path = useMemo(() => geoPath(projection), [projection]);
  const byId = Object.fromEntries(rows.map((r) => [r.airfield, r]));
  const max = Math.max(1, ...rows.filter((r) => r.balanced).map((r) => r.balanced.days_closed));
  const [hover, setHover] = useState(null);
  // in a narrow column (the stage between two panels) keep names only and smaller rings; the panel lists the numbers
  const compact = W - left - right < 760;
  const ringMax = compact ? 13 : 20;
  const labels = compact ? LABEL_COMPACT : LABEL;
  // the current plan's flights, as on the Mission map: the routes whose airfields this weather check is about.
  // Drawn in the map's neutral colour, because blue and orange already mean forecast and observed here.
  const routes = useMemo(() => {
    const out = {};
    for (const s of plan?.sorties || []) {
      const k = `${s.tail}-${s.dest}`;
      out[k] ??= { tail: s.tail, dest: s.dest, base: s.base, coords: s.out_path, back: s.back_path, refuel: s.refuel_at, tonnes: 0 };
      out[k].tonnes += s.tonnes;
    }
    return Object.values(out).map((r) => ({ ...r, dim: !!selected && ![r.dest, r.base, r.refuel].includes(selected) }));
  }, [plan, selected]);
  const line = (coords) => path({ type: "LineString", coordinates: coords });

  return (
    <figure className="map val-map">
      <div className="map-canvas" ref={box} onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`); e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
      }}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" preserveAspectRatio="xMidYMid slice"
          aria-label="Map: days each airfield would be closed by the forecast, and days with real bad weather">
          <defs><clipPath id="val-frame"><rect width={W} height={H} rx="6" /></clipPath></defs>
          <g clipPath="url(#val-frame)">
            <rect width={W} height={H} className="sea" />
            <path d={path(geoGraticule10())} className="graticule" />
            {map.features.map((f) => <path key={f.properties.code} d={path(f)} className={`land ${f.properties.cleared ? "cleared" : ""}`} />)}
            <g className="val-routes" aria-hidden="true">
              {routes.map((r) => <path key={`${r.tail}-${r.dest}`} d={line(r.coords)} className={`val-route ${r.dim ? "dim" : ""}`}
                strokeWidth={1.2 + Math.sqrt(r.tonnes) / 4} />)}
              {routes.filter((r) => r.refuel && r.back?.length).map((r) => (
                <path key={`${r.tail}-${r.dest}-back`} d={line(r.back)} className={`val-route back ${r.dim ? "dim" : ""}`} />
              ))}
            </g>
            {!reduced && <Flights key={`vf-${plan?.id}-${W}x${H}`} routes={routes} line={line} idPrefix="vf" color="var(--cream)" />}
            {scenario.airfields.map((a) => {
              const [x, y] = projection([a.lon, a.lat]);
              const b = byId[a.id]?.balanced;
              const R = b ? 5 + ringMax * Math.sqrt(b.days_closed / max) : 5;
              const inner = b && b.days_closed ? R * Math.sqrt(b.days_closed_confirmed / b.days_closed) : 0;
              const [place, shift] = labels[a.id] || ["start", 0];
              const below = place === "below", above = place === "above";
              const side = below || above ? "middle" : place;
              const dx = below || above ? 0 : side === "end" ? -(R + 5) : R + 5;
              const dy = below ? R + 12 : above ? -(R + 8) : compact ? shift / 2 + 4 : shift;
              return (
                <g key={a.id} transform={`translate(${x} ${y})`} className={`val-field ${selected === a.id ? "on" : ""} ${b ? "" : "untested"}`}
                  role={b ? "button" : undefined} tabIndex={b ? 0 : undefined}
                  aria-label={b ? `${cityName(a)}: closed ${b.days_closed} days, ${b.days_closed_confirmed} with real bad weather` : `${cityName(a)}: no METAR reports`}
                  onClick={() => b && onSelect(a.id)} onKeyDown={(e) => { if (b && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onSelect(a.id); } }}
                  onMouseEnter={() => setHover({ a, b })} onMouseLeave={() => setHover(null)}>
                  <circle r={R + 8} className="hit" />
                  <circle r={R} className="closed" />
                  {inner > 0 && <circle r={inner} className="confirmed" />}
                  <text x={dx} y={dy - 2} textAnchor={side} className="field-label">{cityName(a)}</text>
                  {!compact && <text x={dx} y={dy + 11} textAnchor={side} className="val-sub">{b ? `${b.days_closed} → ${b.days_closed_confirmed} d` : "no METAR"}</text>}
                </g>
              );
            })}
          </g>
        </svg>
        <div className="map-light" aria-hidden="true" />
        {hover && (
          <div className="tooltip" role="status" style={{ left: left + 16, top: top + 16 }}>
            <strong>{hover.a.name} ({hover.a.icao})</strong>
            {hover.b ? (
              <>
                <span>Forecast rule closes it {hover.b.days_closed} days (Balanced)</span>
                <span>Real bad weather on {hover.b.days_closed_confirmed} of them · {hover.b.days_observed_bad_and_open} bad days left open</span>
                <span>Click to see its data</span>
              </>
            ) : <span>Not tested: no METAR reports in the archive</span>}
          </div>
        )}
      </div>
      <figcaption className="legend val-legend">
        <span><i className="key-closed" />Days the forecast rule closes the airfield (ring size)</span>
        <span><i className="key-confirmed" />…with a real bad hour observed (core)</span>
        <span><i className="key-untested" />No METAR reports</span>
        <span><i className="key-flight" />Current plan's flights (bright: to or via the selected airfield)</span>
      </figcaption>
    </figure>
  );
}

export function monthly(days, daily, limit) {
  const out = [];
  days.forEach((d, i) => {
    const key = d.slice(0, 7);
    if (!out.length || out[out.length - 1].key !== key) out.push({ key, closed: 0, confirmed: 0, bad: 0, open: 0, n: 0 });
    const m = out[out.length - 1];
    if (daily.fc[i] == null) return;
    const closed = daily.fc[i] > limit, bad = daily.bad[i] > 0;
    m.n += 1; m.closed += closed; m.confirmed += closed && bad; m.bad += bad; m.open += bad && !closed;
  });
  return out;
}

// Monthly: two bars per month, same axis (days).
export function MonthlyBars({ days, daily, limit }) {
  const months = useMemo(() => monthly(days, daily, limit), [days, daily, limit]);
  const [hover, setHover] = useState(null);
  const W = 880, H = 230, L = 34, R = 8, T = 12, B = 26;
  const max = Math.max(5, ...months.map((m) => m.closed));
  const step = max > 20 ? 10 : 5;
  const top = Math.ceil(max / step) * step;
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const band = (W - L - R) / months.length;
  const bw = Math.min(18, (band - 10) / 2);
  const bar = (x, v, cls) => {
    const h = y(0) - y(v);
    if (h <= 0) return null;
    const r = Math.min(4, h, bw / 2);
    return <path className={cls} d={`M${x},${y(0)} V${y(v) + r} Q${x},${y(v)} ${x + r},${y(v)} H${x + bw - r} Q${x + bw},${y(v)} ${x + bw},${y(v) + r} V${y(0)} Z`} />;
  };
  return (
    <figure className="val-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Per month: days closed by the forecast rule and days with real bad weather" onMouseLeave={() => setHover(null)}>
        {Array.from({ length: top / step + 1 }, (_, i) => i * step).map((v) => (
          <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v ? "grid" : "axis"} />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" className="tick">{v}</text></g>
        ))}
        {months.map((m, i) => {
          const x0 = L + i * band + (band - 2 * bw - 2) / 2;
          const [yy, mm] = m.key.split("-");
          return (
            <g key={m.key} onMouseEnter={() => setHover({ m, x: L + i * band + band / 2 })}>
              <rect x={L + i * band} y={T} width={band} height={H - T - B} className="hit" />
              {hover?.m === m && <rect x={L + i * band} y={T} width={band} height={H - T - B} className="hover-band" />}
              {bar(x0, m.closed, "bar-fc")}
              {bar(x0 + bw + 2, m.confirmed, "bar-ob")}
              <text x={L + i * band + band / 2} y={H - 8} textAnchor="middle" className="tick">{MONTHS[Number(mm) - 1]}{mm === "01" || i === 0 ? ` ${yy.slice(2)}` : ""}</text>
            </g>
          );
        })}
      </svg>
      {hover && (
        <div className="tooltip val-tip" style={{ left: `${Math.min(80, Math.max(15, (100 * hover.x) / W))}%`, top: "8%" }}>
          <strong>{hover.m.key} · {hover.m.n} days with data</strong>
          <span><i className="dot fc" />Closed by the forecast rule: {hover.m.closed} days</span>
          <span><i className="dot ob" />…with a real bad hour: {hover.m.confirmed} days</span>
          <span>Real bad days left open: {hover.m.open}</span>
        </div>
      )}
    </figure>
  );
}

// Daily: forecast score and observed score on one 0-1 axis, the limit as a reference line, crosshair tooltip.
export function DailyLines({ days, daily, limit }) {
  const [hover, setHover] = useState(null);
  const W = 880, H = 260, L = 34, R = 84, T = 12, B = 26;
  const n = days.length;
  const x = (i) => L + ((W - L - R) * i) / Math.max(1, n - 1);
  const y = (v) => T + (H - T - B) * (1 - v);
  const line = (vals) => {
    let d = "", pen = false;
    vals.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true;
    });
    return d;
  };
  const monthTicks = days.map((d, i) => [d, i]).filter(([d]) => d.endsWith("-01"));
  // direct labels in the right margin, kept apart from each other and from the limit label
  const lastFc = [...daily.fc].reverse().find((v) => v != null) ?? 0, lastOb = [...daily.ob].reverse().find((v) => v != null) ?? 0;
  const labels = [["Forecast", y(lastFc)], ["Observed", y(lastOb)], [`Limit ${limit.toFixed(2)}`, y(limit)]].sort((a, b) => a[1] - b[1]);
  for (let i = 1; i < labels.length; i++) labels[i][1] = Math.max(labels[i][1], labels[i - 1][1] + 14);
  const move = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - L) / (W - L - R)) * (n - 1));
    setHover(i >= 0 && i < n ? i : null);
  };
  const h = hover;
  return (
    <figure className="val-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Day by day: forecast weather score against observed weather score" onMouseMove={move} onMouseLeave={() => setHover(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((v) => (
          <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v ? "grid" : "axis"} />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" className="tick">{v.toFixed(2)}</text></g>
        ))}
        {monthTicks.map(([d, i]) => <text key={d} x={x(i)} y={H - 8} textAnchor="middle" className="tick">{MONTHS[Number(d.slice(5, 7)) - 1]}</text>)}
        <line x1={L} x2={W - R} y1={y(limit)} y2={y(limit)} className="limit" />
        <path d={line(daily.fc)} className="line-fc" />
        <path d={line(daily.ob)} className="line-ob" />
        {labels.map(([t, ly]) => <text key={t} x={W - R + 8} y={ly + 4} className="end-label">{t}</text>)}
        {h != null && (
          <g>
            <line x1={x(h)} x2={x(h)} y1={T} y2={H - B} className="crosshair" />
            {daily.fc[h] != null && <circle cx={x(h)} cy={y(daily.fc[h])} r="4.5" className="pt-fc" />}
            {daily.ob[h] != null && <circle cx={x(h)} cy={y(daily.ob[h])} r="4.5" className="pt-ob" />}
          </g>
        )}
      </svg>
      {h != null && (
        <div className="tooltip val-tip" style={{ left: `${Math.min(72, Math.max(18, (100 * x(h)) / W))}%`, top: "6%" }}>
          <strong>{days[h]}</strong>
          {daily.fc[h] == null ? <span>No report that day</span> : (
            <>
              <span><i className="dot fc" />Forecast worst score: {daily.fc[h].toFixed(2)}{daily.fc[h] > limit ? " → closed" : ""}</span>
              <span><i className="dot ob" />Observed worst score: {daily.ob[h].toFixed(2)}</span>
              <span>Hours really bad: {daily.bad[h]} of 24{daily.ts[h] ? " · thunderstorm reported" : ""}</span>
              <span>Lowest visibility {daily.vis[h] != null ? `${fmt(daily.vis[h])} m` : "–"} · strongest gust {daily.gust[h] != null ? `${daily.gust[h]} km/h` : "–"}</span>
            </>
          )}
        </div>
      )}
    </figure>
  );
}
