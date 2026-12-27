import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { geoMercator, geoPath, geoGraticule10 } from "d3-geo";
import { TAIL_COLORS, CARGO_NAMES, cityName, fieldNames, riskLabel, fmt } from "../api.js";
import usePrefersReducedMotion from "../hooks/usePrefersReducedMotion.js";

const DEFAULT_SIZE = { w: 880, h: 560 };
const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
const PLANE = "M11 0 7.5 -1.2H2.5L-2 -8.5h-2.75l2 7.3h-4.25L-9 -4h-1.7l1 4-1 4H-9l2-2.8h4.25l-2 7.3H-2L2.5 1.2h5z";
const px = (len) => Math.max(7, len / 70); // seconds per loop for a route this many px long: same speed for every aircraft
const FRAME = { type: "Feature", geometry: { type: "Polygon", coordinates: [[[3.5, 34.4], [3.5, 45], [28.5, 45], [28.5, 34.4], [3.5, 34.4]]] } };
// label placement for crowded airfields: [dx, dy, anchor]
const LABEL = { LGKC: [-1, 10, "end"], LGML: [1, -8, "start"], LGIR: [0, 1, "middle"], LGSA: [-1, 10, "end"], LGST: [1, 4, "start"],
  LGAV: [1, -8, "start"], LGEL: [-1, -6, "end"], LGKL: [-1, 18, "end"] };

function circle(lon, lat, km) {
  const pts = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * 2 * Math.PI;
    pts.push([lon + (km / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.cos(a), lat + (km / 110.57) * Math.sin(a)]);
  }
  return { type: "Feature", geometry: { type: "Polygon", coordinates: [pts.reverse()] } };
}

// Fit the route network to the visible map canvas.
export default function MapView({ activeView, map, scenario, plan, events, labRoute, weather, insets = NO_INSETS }) {
  const [hover, setHover] = useState(null);
  const [showRisk, setShowRisk] = useState(true);
  const reduced = usePrefersReducedMotion();
  const [controls, setControls] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState([0, 0]);
  const drag = useRef(null);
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
  const projection = useMemo(() => {
    const p = geoMercator().fitExtent([[left + 16, top + 16], [W - right - 16, H - bottom - 16]], FRAME);
    const [x,y] = p.translate();
    return p.scale(p.scale()*zoom).translate([W/2+(x-W/2)*zoom+offset[0], H/2+(y-H/2)*zoom+offset[1]]);
  }, [W, H, top, right, bottom, left, zoom, offset]);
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
      <div className="map-canvas" ref={box} style={{touchAction: zoom > 1 ? "none" : "auto", cursor: zoom > 1 ? "grab" : "auto"}}
        onPointerDown={e => {
          if (zoom === 1 || e.target.closest("button")) return;
          drag.current = [e.clientX-offset[0], e.clientY-offset[1]];
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onPointerMove={e => {
          if (!drag.current) return;
          const clamp = (v, size) => Math.max(-size, Math.min(size, v));
          setOffset([clamp(e.clientX-drag.current[0], W*(zoom-1)/2), clamp(e.clientY-drag.current[1], H*(zoom-1)/2)]);
        }}>
        <div className="map-tools">
          <button aria-label="Toggle fullscreen" onClick={() => document.fullscreenElement ? document.exitFullscreen() : box.current.closest("figure").requestFullscreen?.()}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8V3H8M12 3H17V8M17 12V17H12M8 17H3V12" fill="none" stroke="currentColor" strokeWidth="1.6"/></svg>
          </button>
          <button aria-label="Zoom in" disabled={zoom >= 4} onClick={() => setZoom(zoom + .5)}>+</button>
          <button aria-label="Zoom out" disabled={zoom === 1} onClick={() => { setZoom(zoom - .5); setOffset([0,0]); }}>−</button>
        </div>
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
                stroke={TAIL_COLORS[r.tail]} strokeWidth={1.6 + Math.sqrt(r.tonnes) / 8}
                onMouseEnter={() => setHover({ kind: "route", ...r })} onMouseLeave={() => setHover(null)} />
            ))}
            {/* return legs through a refuelling stop (Sigonella, Malta, Athens, Chania), dashed */}
            {Object.values(routes).filter((r) => r.refuel && r.back?.length).map((r) => (
              <path key={`${r.tail}-${r.dest}-back`} d={line(r.back)} className="route-back" stroke={TAIL_COLORS[r.tail]}
                onMouseEnter={() => setHover({ kind: "route", ...r })} onMouseLeave={() => setHover(null)} />
            ))}
          </g>
          {labRoute && <path d={line(labRoute)} className="lab-route" />}
          {fields.map((a) => {
            const [x, y] = projection([a.lon, a.lat]);
            const isRelief = a.role === "relief";
            const r = isRelief ? (W < 500 ? 3 : 5) + Math.sqrt(needs[a.id] || 0) / (W < 500 ? 4 : 2.6) : 5;
            return (
              <g key={a.id} transform={`translate(${x} ${y})`} className={`field ${a.role}`}
                onMouseEnter={() => setHover({ kind: "field", a, need: needs[a.id], got: got[a.id] || 0 })}
                onMouseLeave={() => setHover(null)}>
                <circle r={r + 8} className="hit" />
                {isRelief ? (
                  <>
                    <circle r={r + 3} className={`pulse ${(got[a.id] || 0) < (needs[a.id] || 0) ? "short" : "met"}`} />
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
          <Playback plan={plan} projection={projection} controls={controls} active={activeView} />
        </g>
      </svg>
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
      <figcaption><div className="legend">
        {Object.entries(TAIL_COLORS).map(([t, c]) => <span key={t}><i style={{ background: c }} />{t}</span>)}
        <span><i className="key-need" />Aid needed (filled = delivered)</span>
        <span><i className="key-depot" />Supply / fuel base</span>
        <span><i className="key-back" />Return via refuel stop</span>
        <span><i className="key-hazard" />Blocked area</span>
        <span><i className="key-risk" />Rough weather (calm to severe)</span>
        <label className="risk-toggle"><input type="checkbox" checked={showRisk} onChange={(e) => setShowRisk(e.target.checked)} /> Show weather overlay</label>
      </div><div className="transport" ref={setControls} /></figcaption>
    </figure>
  );
}

// Interpolate positions along each scheduled leg. End time includes turnaround.
function Playback({plan, projection, controls, active}) {
  const [hour, setHour] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  useEffect(() => {
    if (!active || hour >= 48) setPlaying(false);
  }, [active, hour >= 48]);
  useEffect(() => {
    if (!playing || !active) return;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now(), delta = (now-last)*speed/2000;
      last = now;
      setHour(h => Math.min(48, h + delta));
    }, 40);
    return () => clearInterval(timer);
  }, [playing, active, speed]);
  const minutes = Math.floor(hour*60);
  const two = n => String(n).padStart(2, "0");
  const time = hour === 48 ? "48 h · End" : "Day " + (1+Math.floor(hour/24)) + ", " + two(Math.floor(hour)%24) + ":" + two(minutes%60);
  return <>
    <g pointerEvents="none">
      {plan.sorties.map(s => {
        const back = hour >= s.leave_h;
        const start = back ? s.leave_h : s.takeoff_h;
        const end = back ? s.end_h : s.arrive_h;
        if (!(hour >= start && hour < end)) return null;
        const route = back ? (s.back_path?.length ? s.back_path : [...s.out_path].reverse()) : s.out_path;
        const points = route.map(projection);
        const lengths = points.slice(1).map(([x,y],i) => Math.hypot(x-points[i][0],y-points[i][1]));
        let d = lengths.reduce((a,b) => a+b,0)*(hour-start)/(end-start);
        for (const [i,len] of lengths.entries()) {
          if (!len || d > len) { d -= len; continue; }
          const [x,y] = points[i], dx = points[i+1][0]-x, dy = points[i+1][1]-y;
          return <path className="scheduled-plane" key={s.id} d={PLANE} fill="white" stroke={TAIL_COLORS[s.tail]} strokeWidth=".8"
            transform={`translate(${x+dx*d/len} ${y+dy*d/len}) rotate(${Math.atan2(dy,dx)*180/Math.PI})`} />;
        }
        return null;
      })}
    </g>
    {controls && createPortal(<>
      <button aria-label={playing ? "Pause flights" : "Play flights"} onClick={() => {
        if (hour >= 48) setHour(0);
        setPlaying(!playing);
      }}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d={playing ? "M3 2h4v12H3zM9 2h4v12H9z" : "M4 2l10 6-10 6z"}/></svg>
      </button>
      <select aria-label="Playback speed" value={speed} onChange={e => setSpeed(Number(e.target.value))}>
        {[.5,1,2,4].map(n => <option value={n} key={n}>{n}×</option>)}
      </select>
      <span>{time}</span>
      <input aria-label="Flight time" aria-valuetext={time} type="range" min="0" max="48" step="0.01" value={hour} onChange={e => setHour(Number(e.target.value))}/>
      <small>Estimated positions</small>
    </>, controls)}
  </>;
}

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
