import { useEffect, useMemo, useRef } from "react";
import { geoMercator, geoPath, geoGraticule10 } from "d3-geo";
import usePrefersReducedMotion from "../hooks/usePrefersReducedMotion.js";

const W = 1440, H = 560;
const FRAME = { type: "Feature", geometry: { type: "Polygon", coordinates: [[[3.5, 34.4], [3.5, 45], [28.5, 45], [28.5, 34.4], [3.5, 34.4]]] } };
const CENTER_LAT = 39.2;    // vertical centre of the visible band
const EASE_MS = 70;         // time constant of the light following the cursor (~120 ms to get most of the way)
const SWEEP_X = 9000, SWEEP_Y = 6100; // ms per sweep on touch screens
const TOUCH_HOLD = 2500;    // ms the light stays where a finger left it before sweeping again

// "Radar flashlight": the real airlift network (borders, airfields, planned routes) drawn faintly behind the hero,
// visible only inside a soft circle of light that follows the cursor. Touch screens get a slow automatic sweep that
// follows the finger while it is down. Reduced motion: the network is shown still and faint, without the light.
// Only a CSS mask moves; the hero text sits above this layer and is never masked.
export default function HeroRadar({ map, scenario, plan }) {
  const reduced = usePrefersReducedMotion();
  const layer = useRef(null);

  const projection = useMemo(() => geoMercator().fitWidth(W, FRAME), []);
  const path = useMemo(() => geoPath(projection), [projection]);
  const top = projection([16, CENTER_LAT])[1] - H / 2;

  const relief = useMemo(() => new Set(scenario.needs.map((n) => n.airfield)), [scenario]);
  const routes = useMemo(() => {
    const seen = new Map();
    for (const s of plan?.sorties || []) seen.set(`${s.base}-${s.dest}`, s.out_path);
    return [...seen.entries()];
  }, [plan]);

  useEffect(() => {
    const el = layer.current;
    const hero = el?.parentElement;
    if (!el || !hero || reduced || typeof requestAnimationFrame !== "function") return;

    const sweep = !!window.matchMedia?.("(hover: none)").matches;
    const cur = { x: 0, y: 0 }, target = { x: 0, y: 0 };
    let raf = 0, last = 0, visible = true, touchedAt = -Infinity, placed = false;

    const put = () => { el.style.setProperty("--x", `${cur.x}px`); el.style.setProperty("--y", `${cur.y}px`); };
    const frame = () => {
      const now = performance.now();
      raf = 0;
      const dt = Math.min(64, now - (last || now));
      last = now;
      if (sweep && now - touchedAt > TOUCH_HOLD) {
        const { width, height } = hero.getBoundingClientRect();
        target.x = width * (0.5 + 0.42 * Math.sin((now / SWEEP_X) * 2 * Math.PI));
        target.y = height * (0.5 + 0.32 * Math.sin((now / SWEEP_Y) * 2 * Math.PI));
      }
      const k = 1 - Math.exp(-dt / EASE_MS);
      cur.x += (target.x - cur.x) * k;
      cur.y += (target.y - cur.y) * k;
      put();
      const settled = Math.abs(target.x - cur.x) < 0.5 && Math.abs(target.y - cur.y) < 0.5;
      if (visible && (sweep || !settled)) raf = requestAnimationFrame(frame);
      else last = 0;
    };
    const kick = () => { if (!raf && visible) raf = requestAnimationFrame(frame); };

    const move = (e) => {
      const r = hero.getBoundingClientRect();
      target.x = e.clientX - r.left; target.y = e.clientY - r.top;
      if (!placed) { cur.x = target.x; cur.y = target.y; placed = true; put(); } // first touch: no glide in from a corner
      if (e.pointerType === "touch") touchedAt = performance.now();
      el.classList.add("lit");
      kick();
    };
    const leave = (e) => { if (e.pointerType !== "touch" && !sweep) { el.classList.remove("lit"); placed = false; } };

    hero.addEventListener("pointermove", move, { passive: true });
    hero.addEventListener("pointerdown", move, { passive: true });
    hero.addEventListener("pointerleave", leave);

    let io;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && sweep) kick(); });
      io.observe(hero);
    }
    if (sweep) { el.classList.add("lit"); placed = true; kick(); }

    return () => {
      cancelAnimationFrame(raf);
      io?.disconnect();
      hero.removeEventListener("pointermove", move);
      hero.removeEventListener("pointerdown", move);
      hero.removeEventListener("pointerleave", leave);
      el.classList.remove("lit");
    };
  }, [reduced]);

  return (
    <div ref={layer} className={`hero-radar ${reduced ? "still" : ""}`} aria-hidden="true">
      <svg viewBox={`0 ${top} ${W} ${H}`} preserveAspectRatio="xMidYMid slice" focusable="false">
        <path d={path(geoGraticule10())} className="radar-grid" />
        {map.features.map((f) => <path key={f.properties.code} d={path(f)} className="radar-land" />)}
        {routes.map(([k, coords]) => <path key={k} d={path({ type: "LineString", coordinates: coords })} className="radar-route" />)}
        {scenario.airfields.map((a) => {
          const [x, y] = projection([a.lon, a.lat]);
          const need = relief.has(a.id);
          return (
            <g key={a.id} transform={`translate(${x} ${y})`} className={need ? "radar-field need" : "radar-field"}>
              {need && <circle r="11" className="radar-ring" />}
              <circle r={need ? 3.5 : 2.5} />
              {need && <text x="15" y="4">{a.icao}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
