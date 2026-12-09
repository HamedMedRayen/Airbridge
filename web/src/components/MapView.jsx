import { useMemo, useState } from "react";
import { geoMercator, geoPath, geoGraticule10 } from "d3-geo";
import { TAIL_COLORS, CARGO_NAMES, cityName, fieldNames, riskLabel, fmt } from "../api.js";

const W = 880, H = 560;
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

export default function MapView({ map, scenario, plan, events, labRoute, weather }) {
  const [hover, setHover] = useState(null);
  const [showRisk, setShowRisk] = useState(true);
  const projection = useMemo(() => geoMercator().fitExtent([[10, 10], [W - 10, H - 10]], FRAME), []);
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
    routes[k] ??= { tail: s.tail, dest: s.dest, coords: s.out_path, tonnes: 0, sorties: 0, refuel: s.refuel_at };
    routes[k].tonnes += s.tonnes; routes[k].sorties += 1;
  }
  const line = (coords) => path({ type: "LineString", coordinates: coords });
  const fields = scenario.airfields;
  const names = useMemo(() => fieldNames(scenario), [scenario]);

  return (
    <figure className="map">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Map of airfields and planned routes">
        <defs>
          <pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" fill="#e9d9a6" fillOpacity=".08" /><line x1="0" y1="0" x2="0" y2="8" stroke="#e9d9a6" strokeWidth="2" strokeOpacity=".7" />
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
                  fill="#eef3f6" fillOpacity={0.62 * c.risk} />;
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
          {Object.values(routes).map((r) => (
            <path key={`${r.tail}-${r.dest}`} d={line(r.coords)} className="route"
              stroke={TAIL_COLORS[r.tail]} strokeWidth={1.5 + Math.sqrt(r.tonnes) / 3}
              onMouseEnter={() => setHover({ kind: "route", ...r })} onMouseLeave={() => setHover(null)} />
          ))}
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
      {hover && (
        <div className="tooltip" role="status">
          {hover.kind === "field" ? (
            <>
              <strong>{hover.a.name} ({hover.a.icao})</strong>
              <span>Runway {fmt(hover.a.runway_m)} m · up to {hover.a.parking} aircraft parked</span>
              {weather?.fields[hover.a.id]?.risk > 0.05 && (
                <span>Weather: {riskLabel(weather.fields[hover.a.id].risk)} ({weather.fields[hover.a.id].risk.toFixed(2)}, {weather.fields[hover.a.id].cause})</span>
              )}
              {hover.need ? <span>{fmt(hover.got)} of {fmt(hover.need)} t delivered</span> : <span>{hover.a.role === "depot" ? "Supply depot" : "Refuelling & support base"}</span>}
            </>
          ) : (
            <>
              <strong>{hover.tail} → {names[hover.dest]} ({hover.dest})</strong>
              <span>{hover.sorties} round-trip flight{hover.sorties > 1 ? "s" : ""} · {fmt(hover.tonnes)} t carried</span>
              {hover.refuel && <span>Refuels at {names[hover.refuel]} ({hover.refuel}) on return</span>}
            </>
          )}
        </div>
      )}
      <figcaption className="legend">
        {Object.entries(TAIL_COLORS).map(([t, c]) => <span key={t}><i style={{ background: c }} />{t}</span>)}
        <span><i className="key-need" />Aid needed (filled = delivered)</span>
        <span><i className="key-depot" />Supply / fuel base</span>
        <span><i className="key-hazard" />Blocked area</span>
        <span><i className="key-risk" />Rough weather (calm to severe)</span>
        <label className="risk-toggle"><input type="checkbox" checked={showRisk} onChange={(e) => setShowRisk(e.target.checked)} /> Show weather overlay</label>
      </figcaption>
    </figure>
  );
}

function pos(projection, lon, lat) {
  const [x, y] = projection([lon, lat]);
  return { x, y };
}
export { CARGO_NAMES };
