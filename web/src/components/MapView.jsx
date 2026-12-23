import { useEffect, useMemo, useRef, useState } from "react";
import { geoMercator, geoPath, geoGraticule10 } from "d3-geo";
import { TAIL_COLORS, CARGO_NAMES, cityName, fieldNames, riskLabel, fmt } from "../api.js";
import usePrefersReducedMotion from "../hooks/usePrefersReducedMotion.js";

const DEFAULT_SIZE = { w: 880, h: 560 };
const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
const PLANE = "M11 0 7.5 -1.2H2.5L-2 -8.5h-2.75l2 7.3h-4.25L-9 -4h-1.7l1 4-1 4H-9l2-2.8h4.25l-2 7.3H-2L2.5 1.2h5z";
const px = (len) => Math.max(7, len / 70); // seconds per loop for a route this many px long: same speed for every aircraft
const FRAME = { type: "Feature", geometry: { type: "Polygon", coordinates: [[[3.5, 34.4], [3.5, 45], [28.5, 45], [28.5, 34.4], [3.5, 34.4]]] } };
// label placement for crowded airfields: [dx, dy, anchor]
const LABEL = { LGKC: [-1, 16, "end"], LGML: [1, -8, "start"], LGIR: [0, 1, "middle"], LGSA: [-1, 4, "end"], LGST: [1, 4, "start"],
  LGAV: [1, -8, "start"], LGEL: [-1, -6, "end"], LGKL: [-1, 18, "end"] };

function circle(lon, lat, km) {
  const pts = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * 2 * Math.PI;
    pts.push([lon + (km / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.cos(a), lat + (km / 110.57) * Math.sin(a)]);
  }
  return { type: "Feature", geometry: { type: "Polygon", coordinates: [pts.reverse()] } };
}

// The mission map fills its container. `insets` (px) keep the area of operations clear of panels floating over the map,
// while sea and land run on underneath them. Effects, like the hero's: routes draw themselves in after each replan,
// every aircraft flies its route out and back with a trail, relief airfields still short of aid pulse, a radar sweep
// turns over the relief area and a soft light follows the cursor. Reduced motion: all of it holds still.
export default function MapView({ map, scenario, plan, events, labRoute, weather, insets = NO_INSETS }) {
  const [hover, setHover] = useState(null);
  const [showRisk, setShowRisk] = useState(true);
  const reduced = usePrefersReducedMotion();
  const box = useRef(null);
  const [size, setSize] = useState(DEFAULT_SIZE);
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
  const active = new Set(events);
  const closedCountry = scenario.events.find((e) => e.id === "italy_airspace" && active.has(e.id))?.target;
  const storm = active.has("ionian_storm") ? scenario.zones[0] : null;
  const damaged = active.has("runway_kalamata") ? "LGKL" : null;

  const needs = {};
  for (const n of scenario.needs) needs[n.airfield] = (needs[n.airfield] || 0) + n.tonnes;
  const got = {};
  for (const s of plan?.sorties || []) got[s.dest] = (got[s.dest] || 0) + s.tonnes;

  // one line per aircraft and destination, thicker when more tonnes flew that way
  const routes = {};
  for (const s of plan?.sorties || []) {
    const k = `${s.tail}-${s.dest}`;
    routes[k] ??= { tail: s.tail, dest: s.dest, coords: s.out_path, back: s.back_path, tonnes: 0, sorties: 0, refuel: s.refuel_at };
    routes[k].tonnes += s.tonnes; routes[k].sorties += 1;
  }
  const refuels = {}; // fuel base -> flights that stop there on the way back
  for (const s of plan?.sorties || []) if (s.refuel_at) refuels[s.refuel_at] = (refuels[s.refuel_at] || 0) + 1;
  const line = (coords) => path({ type: "LineString", coordinates: coords });
  const fields = scenario.airfields;
  const names = useMemo(() => fieldNames(scenario), [scenario]);

  return (
    <figure className={`map ${reduced ? "still" : ""}`}>
      <div className="map-canvas" ref={box} onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`); e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
      }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Map of airfields and planned routes" preserveAspectRatio="xMidYMid slice">
        <defs>
          <pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" className="hatch-bg" /><line x1="0" y1="0" x2="0" y2="8" className="hatch-line" />
          </pattern>
          <filter id="cloud" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="7" /></filter>
          <clipPath id="frame"><rect width={W} height={H} rx="6" /></clipPath>
        </defs>
        <g clipPath="url(#frame)">
          <rect width={W} height={H} className="sea" />
          <path d={path(geoGraticule10())} className="graticule" />
          {map.features.map((f) => (
            <path key={f.properties.code} d={path(f)}
              className={`land ${f.properties.cleared ? "cleared" : ""}`}
              fill={f.properties.code === closedCountry ? "url(#hatch)" : undefined} />
          ))}
          {showRisk && weather && (
            <g className="risk-layer" filter="url(#cloud)" aria-hidden="true">
              {weather.cells.map((c) => {
                const h = weather.cell_deg / 2;
                return <path key={`${c.lat}_${c.lon}`} d={path({ type: "Feature", geometry: { type: "Polygon",
                  coordinates: [[[c.lon - h, c.lat - h], [c.lon - h, c.lat + h], [c.lon + h, c.lat + h], [c.lon + h, c.lat - h], [c.lon - h, c.lat - h]]] } })}
                  fillOpacity={0.62 * c.risk} />;
              })}
            </g>
          )}
          {storm && (
            <g className="storm">
              <path d={path(circle(storm.lon, storm.lat, storm.radius_km))} fill="url(#hatch)" />
              <text {...pos(projection, storm.lon, storm.lat)} textAnchor="middle" className="hazard-label">Storm, no flight</text>
            </g>
          )}
          {closedCountry && (() => { const [x, y] = projection([11.5, 43.3]); return <text x={x} y={y} textAnchor="middle" className="hazard-label">Italian airspace closed</text>; })()}
          <g key={plan?.id} className="routes">
            {Object.values(routes).map((r, i) => (
              <path key={`${r.tail}-${r.dest}`} d={line(r.coords)} className="route" pathLength="1"
                style={{ animationDelay: `${i * 90}ms` }}
                stroke={TAIL_COLORS[r.tail]} strokeWidth={1.5 + Math.sqrt(r.tonnes) / 3}
                onMouseEnter={() => setHover({ kind: "route", ...r })} onMouseLeave={() => setHover(null)} />
            ))}
            {/* return legs through a refuelling stop (Sigonella, Malta, Athens, Chania), dashed */}
            {Object.values(routes).filter((r) => r.refuel && r.back?.length).map((r) => (
              <path key={`${r.tail}-${r.dest}-back`} d={line(r.back)} className="route-back" stroke={TAIL_COLORS[r.tail]}
                onMouseEnter={() => setHover({ kind: "route", ...r })} onMouseLeave={() => setHover(null)} />
            ))}
          </g>
          {!reduced && <Flights key={`f-${plan?.id}-${W}x${H}`} routes={Object.values(routes)} line={line} />}
          {labRoute && <path d={line(labRoute)} className="lab-route" />}
          {fields.map((a) => {
            const [x, y] = projection([a.lon, a.lat]);
            const isRelief = a.role === "relief";
            const r = isRelief ? 5 + Math.sqrt(needs[a.id] || 0) / 1.6 : 5;
            return (
              <g key={a.id} transform={`translate(${x} ${y})`} className={`field ${a.role}`}
                onMouseEnter={() => setHover({ kind: "field", a, need: needs[a.id], got: got[a.id] || 0 })}
                onMouseLeave={() => setHover(null)}>
                <circle r={r + 8} className="hit" />
                {isRelief ? (
                  <>
                    {!reduced && <circle r={r} className={`pulse ${(got[a.id] || 0) < (needs[a.id] || 0) ? "short" : "met"}`} />}
                    <circle r={r} className="need" />
                    <circle r={r * Math.sqrt(Math.min(1, (got[a.id] || 0) / (needs[a.id] || 1)))} className="met" />
                  </>
                ) : <rect x={-5} y={-5} width={10} height={10} className="depot" transform="rotate(45)" />}
                {a.id === damaged && <text y={-r - 6} textAnchor="middle" className="hazard-label">Runway 1,250 m</text>}
                {(() => { const [dx, dy, anchor] = LABEL[a.id] || [1, 4, "start"];
                  const off = r + 5;
                  return <text x={dx * off} y={a.id === "LGIR" ? r + 13 : dy} textAnchor={anchor} className="field-label">{cityName(a)}</text>; })()}
              </g>
            );
          })}
        </g>
      </svg>
      {(() => { const [cx, cy] = projection([23.6, 36.6]); // the relief area: south Peloponnese to Crete
        return <div className="map-sweep" aria-hidden="true" style={{ "--cx": `${(100 * cx) / W}%`, "--cy": `${(100 * cy) / H}%` }} />; })()}
      <div className="map-light" aria-hidden="true" />
      {hover && (
        <div className="tooltip" role="status" style={{ left: left + 16, top: top + 16 }}>
          {hover.kind === "field" ? (
            <>
              <strong>{hover.a.name} ({hover.a.icao})</strong>
              <span>Runway {fmt(hover.a.runway_m)} m · up to {hover.a.parking} aircraft parked</span>
              {weather?.fields[hover.a.id]?.risk > 0.05 && (
                <span>Weather: {riskLabel(weather.fields[hover.a.id].risk)} ({weather.fields[hover.a.id].risk.toFixed(2)}, {weather.fields[hover.a.id].cause})</span>
              )}
              {hover.need ? <span>{fmt(hover.got)} of {fmt(hover.need)} t delivered</span> : <span>{hover.a.role === "depot" ? "Supply depot" : "Refuelling & support base"}</span>}
              {hover.a.role === "support" && (
                <span>{refuels[hover.a.id]
                  ? `Refuel stop for ${refuels[hover.a.id]} flight${refuels[hover.a.id] > 1 ? "s" : ""} in this plan (dashed return routes)`
                  : "Not used in this plan: no flight needs to stop here to get home or to carry more"}</span>
              )}
            </>
          ) : (
            <>
              <strong>{hover.tail} → {names[hover.dest]} ({hover.dest})</strong>
              <span>{hover.sorties} round-trip flight{hover.sorties > 1 ? "s" : ""} · {fmt(hover.tonnes)} t carried</span>
              {hover.refuel && <span>Refuels at {names[hover.refuel]} ({hover.refuel}) on return (dashed line)</span>}
            </>
          )}
        </div>
      )}
      </div>
      <figcaption className="legend">
        {Object.entries(TAIL_COLORS).map(([t, c]) => <span key={t}><i style={{ background: c }} />{t}</span>)}
        <span><i className="key-need" />Aid needed (filled = delivered)</span>
        <span><i className="key-depot" />Supply / fuel base</span>
        <span><i className="key-back" />Return via refuel stop</span>
        <span><i className="key-hazard" />Blocked area</span>
        <span><i className="key-risk" />Rough weather (calm to severe)</span>
        <label className="risk-toggle"><input type="checkbox" checked={showRisk} onChange={(e) => setShowRisk(e.target.checked)} /> Show weather overlay</label>
      </figcaption>
    </figure>
  );
}

// Each aircraft flies its drawn route out and back along the same line, forever, all at the same speed, with a fading
// trail. (The real return leg can differ, e.g. via a refuelling stop; it isn't drawn, so the plane doesn't fly it.)
export function Flights({ routes, line, idPrefix = "fr", color }) {
  const ref = useRef(null);
  const [lens, setLens] = useState(null);
  useEffect(() => { // real path lengths, so every aircraft flies at the same speed
    const paths = ref.current?.querySelectorAll(".flight-route");
    if (paths?.length && paths[0].getTotalLength) setLens([...paths].map((p) => p.getTotalLength()));
  }, [routes]);
  return (
    <g ref={ref} className="flights" aria-hidden="true">
      {routes.map((r, i) => {
        const d = line([...r.coords, ...[...r.coords].reverse().slice(1)]);
        const id = `${idPrefix}-${r.tail}-${r.dest}`;
        const dur = `${px(lens?.[i] ?? 900)}s`, begin = `${-(i * 2.3)}s`;
        return (
          <g key={id} style={{ "--c": color || TAIL_COLORS[r.tail] }} className={r.dim ? "flight-dim" : undefined}>
            <path id={id} d={d} className="flight-route" />
            <path d={d} pathLength="1" className="flight-trail" strokeDasharray="0.06 2">
              <animate attributeName="stroke-dashoffset" from="0.06" to="-0.94" dur={dur} begin={begin} repeatCount="indefinite" />
            </path>
            <path d={PLANE} className="flight-plane">
              <animateMotion dur={dur} begin={begin} repeatCount="indefinite" rotate="auto"><mpath href={`#${id}`} /></animateMotion>
            </path>
          </g>
        );
      })}
    </g>
  );
}

function pos(projection, lon, lat) {
  const [x, y] = projection([lon, lat]);
  return { x, y };
}
export { CARGO_NAMES };
