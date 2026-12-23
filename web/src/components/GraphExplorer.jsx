import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.js";

const GROUP_COLORS = {
  Airfield: "#36b595",
  Aircraft: "#58a6ff",
  AircraftType: "#9887ef",
  Cargo: "#e9c46a",
  Event: "#f08a7a",
  WeatherZone: "#e76624",
  Airspace: "#4cc9f0",
  Waypoint: "#6e8a9c",
  Leg: "#b5838d",
};

const W = 820;
const H = 520;

function computeLayout(nodes, edges, layout, centerId) {
  const pos = {};
  const n = nodes.length;
  if (!n) return pos;

  if (layout === "cluster") {
    const groups = [...new Set(nodes.map((x) => x.group))];
    const R = Math.min(W, H) * 0.34;
    groups.forEach((g, gi) => {
      const items = nodes.filter((x) => x.group === g);
      const ga = (gi / groups.length) * Math.PI * 2 - Math.PI / 2;
      const cx = W / 2 + Math.cos(ga) * R;
      const cy = H / 2 + Math.sin(ga) * R;
      const subR = Math.min(95, 24 + items.length * 7);
      items.forEach((item, idx) => {
        if (items.length === 1) {
          pos[item.id] = { x: cx, y: cy };
        } else {
          const a = (idx / items.length) * Math.PI * 2;
          pos[item.id] = { x: cx + Math.cos(a) * subR, y: cy + Math.sin(a) * subR };
        }
      });
    });
    return pos;
  }

  if (layout === "radial") {
    const hop1 = new Set();
    for (const e of edges) {
      if (e.source === centerId) hop1.add(e.target);
      if (e.target === centerId) hop1.add(e.source);
    }
    const ring1 = nodes.filter((x) => x.id !== centerId && hop1.has(x.id));
    const ring2 = nodes.filter((x) => x.id !== centerId && !hop1.has(x.id));
    pos[centerId] = { x: W / 2, y: H / 2 };
    ring1.forEach((item, i) => {
      const a = (i / Math.max(ring1.length, 1)) * Math.PI * 2 - Math.PI / 2;
      pos[item.id] = { x: W / 2 + Math.cos(a) * 145, y: H / 2 + Math.sin(a) * 125 };
    });
    ring2.forEach((item, i) => {
      const a = (i / Math.max(ring2.length, 1)) * Math.PI * 2 - Math.PI / 4;
      pos[item.id] = { x: W / 2 + Math.cos(a) * 265, y: H / 2 + Math.sin(a) * 205 };
    });
    return pos;
  }

  // Deterministic force-directed layout initialized in a golden-angle spiral
  nodes.forEach((item, i) => {
    if (item.id === centerId) {
      pos[item.id] = { x: W / 2, y: H / 2 };
    } else {
      const a = i * 2.39996;
      const r = 45 + Math.sqrt(i + 1) * 32;
      pos[item.id] = { x: W / 2 + Math.cos(a) * r, y: H / 2 + Math.sin(a) * r };
    }
  });

  const vel = Object.fromEntries(nodes.map((x) => [x.id, { vx: 0, vy: 0 }]));
  const ideal = Math.max(72, Math.min(130, 560 / Math.sqrt(n)));

  for (let iter = 0; iter < 140; iter++) {
    const cool = 1 - iter / 150;
    for (let i = 0; i < n; i++) {
      const a = nodes[i].id;
      for (let j = i + 1; j < n; j++) {
        const b = nodes[j].id;
        let dx = pos[a].x - pos[b].x;
        let dy = pos[a].y - pos[b].y;
        const d2 = dx * dx + dy * dy + 0.01;
        const d = Math.sqrt(d2);
        const rep = (ideal * ideal * 0.55) / d2;
        const fx = (dx / d) * rep;
        const fy = (dy / d) * rep;
        vel[a].vx += fx; vel[a].vy += fy;
        vel[b].vx -= fx; vel[b].vy -= fy;
      }
    }
    for (const e of edges) {
      const pa = pos[e.source];
      const pb = pos[e.target];
      if (!pa || !pb) continue;
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const pull = ((d - ideal) * 0.06);
      const fx = (dx / d) * pull;
      const fy = (dy / d) * pull;
      vel[e.source].vx += fx; vel[e.source].vy += fy;
      vel[e.target].vx -= fx; vel[e.target].vy -= fy;
    }
    for (const item of nodes) {
      const id = item.id;
      const gx = (W / 2 - pos[id].x) * (id === centerId ? 0.08 : 0.018);
      const gy = (H / 2 - pos[id].y) * (id === centerId ? 0.08 : 0.018);
      vel[id].vx = (vel[id].vx + gx) * 0.72 * cool;
      vel[id].vy = (vel[id].vy + gy) * 0.72 * cool;
      pos[id].x = Math.max(42, Math.min(W - 42, pos[id].x + Math.max(-18, Math.min(18, vel[id].vx))));
      pos[id].y = Math.max(42, Math.min(H - 42, pos[id].y + Math.max(-18, Math.min(18, vel[id].vy))));
    }
  }
  return pos;
}

export default function GraphExplorer() {
  const [data, setData] = useState(null);
  const [mode, setMode] = useState("ego");
  const [center, setCenter] = useState("LGKL");
  const [query, setQuery] = useState("LGKL");
  const [includeLegs, setIncludeLegs] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [layout, setLayout] = useState("force");
  const [selectedId, setSelectedId] = useState("LGKL");
  const [selectedEdge, setSelectedEdge] = useState(null);
  const [positions, setPositions] = useState({});
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [error, setError] = useState("");
  const dragRef = useRef(null);
  const svgRef = useRef(null);

  useEffect(() => {
    let active = true;
    setError("");
    api.graph({ mode, center, include_legs: includeLegs })
      .then((res) => {
        if (!active) return;
        setData(res);
        setSelectedId((prev) => (res.nodes.some((n) => n.id === prev) ? prev : res.center));
        setSelectedEdge(null);
      })
      .catch((e) => active && setError(e.message));
    return () => { active = false; };
  }, [mode, center, includeLegs]);

  useEffect(() => {
    if (!data) return;
    setPositions(computeLayout(data.nodes, data.edges, layout, data.center));
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [data, layout]);

  const nodeMap = useMemo(
    () => Object.fromEntries((data?.nodes || []).map((n) => [n.id, n])),
    [data]
  );

  const focused = nodeMap[selectedId] || nodeMap[data?.center] || data?.nodes?.[0] || null;

  const stats = useMemo(() => {
    if (!data || !focused) return { hop1: new Set(), hop2: new Set(), outCount: 0, inCount: 0, byType: [] };
    const hop1 = new Set();
    let outCount = 0;
    let inCount = 0;
    for (const e of data.edges) {
      if (e.source === focused.id) { hop1.add(e.target); outCount++; }
      if (e.target === focused.id) { hop1.add(e.source); inCount++; }
    }
    const hop2 = new Set(hop1);
    for (const e of data.edges) {
      if (hop1.has(e.source) && e.target !== focused.id) hop2.add(e.target);
      if (hop1.has(e.target) && e.source !== focused.id) hop2.add(e.source);
    }
    const counts = {};
    for (const nid of hop1) {
      const g = nodeMap[nid]?.group;
      if (g) counts[g] = (counts[g] || 0) + 1;
    }
    return { hop1, hop2, outCount, inCount, byType: Object.entries(counts).sort((a, b) => b[1] - a[1]) };
  }, [data, focused, nodeMap]);

  function inspectTarget(target) {
    const clean = target.trim();
    if (!clean || !data) return;
    const match = data.searchable.find(
      (n) => n.id.toLowerCase() === clean.toLowerCase() || n.title.toLowerCase() === clean.toLowerCase()
    ) || data.searchable.find((n) => n.title.toLowerCase().includes(clean.toLowerCase()) || n.id.toLowerCase().includes(clean.toLowerCase()));
    const nextId = match ? match.id : clean;
    setQuery(nextId);
    setCenter(nextId);
    setSelectedId(nextId);
  }

  function svgPoint(clientX, clientY) {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: ((clientX - rect.left) / rect.width) * W, y: ((clientY - rect.top) / rect.height) * H };
  }

  function onWheel(e) {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((z) => Math.max(0.45, Math.min(3.2, Number((z * factor).toFixed(2)))));
  }

  function startPan(e) {
    if (e.target.closest("[data-node]") || e.target.closest("[data-edge]")) return;
    dragRef.current = { kind: "pan", startX: e.clientX, startY: e.clientY, pan0: pan };
  }

  function startNodeDrag(e, id) {
    e.stopPropagation();
    const pt = svgPoint(e.clientX, e.clientY);
    dragRef.current = { kind: "node", id, moved: false, startPt: pt, pos0: positions[id] };
  }

  function onMouseMove(e) {
    const d = dragRef.current;
    if (!d) return;
    if (d.kind === "pan") {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return;
      const dx = ((e.clientX - d.startX) / rect.width) * W;
      const dy = ((e.clientY - d.startY) / rect.height) * H;
      setPan({ x: d.pan0.x + dx, y: d.pan0.y + dy });
    } else if (d.kind === "node" && d.pos0) {
      const pt = svgPoint(e.clientX, e.clientY);
      const dx = (pt.x - d.startPt.x) / zoom;
      const dy = (pt.y - d.startPt.y) / zoom;
      if (Math.hypot(dx, dy) > 2) d.moved = true;
      setPositions((prev) => ({ ...prev, [d.id]: { x: d.pos0.x + dx, y: d.pos0.y + dy } }));
    }
  }

  function endDrag() {
    const d = dragRef.current;
    dragRef.current = null;
    if (d?.kind === "node" && !d.moved) {
      setSelectedId(d.id);
      setQuery(d.id);
      setSelectedEdge(null);
    }
  }

  const activeGroups = useMemo(() => [...new Set((data?.nodes || []).map((n) => n.group))], [data]);

  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Loading the knowledge graph…</p>;

  return (
    <div className="bloom">
      <div className="bloom-topbar">
        <div className="bloom-title">
          <span className="bloom-kicker">KNOWLEDGE GRAPH</span>
          <h3>Neo4j Bloom explorer</h3>
          <p className="muted small">Drag to pan, scroll to zoom, drag nodes to rearrange, or double-click any node to focus its neighborhood.</p>
          <p className="muted small">
            This is the fixed knowledge base the planner reads (airfields, aircraft, cargo, possible problems); it does not
            change with the Mission choices. The routes and flights computed from it are on the Mission map.
            {" "}REFUELS and DIRECT_LEG link the fuel bases (Sigonella, Malta, Athens, Chania) to the aircraft and airfields.
          </p>
        </div>
        <div className="bloom-toggles">
          <button type="button" className={`bloom-pill ${showLabels ? "on" : ""}`} onClick={() => setShowLabels((v) => !v)}>
            Link labels: {showLabels ? "ON" : "OFF"}
          </button>
          <button type="button" className={`bloom-pill ${includeLegs ? "on" : ""}`} onClick={() => setIncludeLegs((v) => !v)}>
            Routing legs: {includeLegs ? "ON" : "OFF"}
          </button>
          <button type="button" className={`bloom-pill ${mode === "domain" ? "on" : ""}`}
            onClick={() => setMode((m) => (m === "ego" ? "domain" : "ego"))}>
            {mode === "ego" ? "Full domain view" : "Neighborhood view"}
          </button>
        </div>
      </div>

      <div className="bloom-grid">
        <div className="bloom-canvas-card">
          <div className="bloom-card-head">
            <div>
              <strong>{focused ? `${focused.title} · ${mode === "ego" ? "local neighborhood" : "full graph"}` : "Knowledge graph"}</strong>
              <small className="muted">Showing {data.nodes.length} nodes; {data.edges.length} relationships</small>
            </div>
            <form className="bloom-search" onSubmit={(e) => { e.preventDefault(); inspectTarget(query); }}>
              <input list="bloom-nodes" value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Node ID or city (e.g. LGKL)" aria-label="Inspect node" />
              <datalist id="bloom-nodes">
                {data.searchable.map((n) => <option key={n.id} value={n.id}>{n.title} ({n.group})</option>)}
              </datalist>
              <button type="submit" className="bloom-inspect">Inspect</button>
            </form>
          </div>

          <div className="bloom-stage">
            <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="bloom-svg"
              onWheel={onWheel} onMouseDown={startPan} onMouseMove={onMouseMove}
              onMouseUp={endDrag} onMouseLeave={endDrag} role="img" aria-label="Interactive Neo4j knowledge graph">
              <defs>
                <marker id="bloom-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#6e8a9c" fillOpacity="0.7" />
                </marker>
                <marker id="bloom-arrow-hi" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#e9d9a6" />
                </marker>
              </defs>

              <g transform={`translate(${W / 2 + pan.x} ${H / 2 + pan.y}) scale(${zoom}) translate(${-W / 2} ${-H / 2})`}>
                {data.edges.map((e) => {
                  const p1 = positions[e.source];
                  const p2 = positions[e.target];
                  if (!p1 || !p2) return null;
                  const isEdgeSel = selectedEdge?.id === e.id;
                  const isNear = focused && (e.source === focused.id || e.target === focused.id);
                  const dx = p2.x - p1.x;
                  const dy = p2.y - p1.y;
                  const len = Math.hypot(dx, dy) || 1;
                  const rEnd = e.target === focused?.id ? 21 : 16;
                  const x2 = p2.x - (dx / len) * rEnd;
                  const y2 = p2.y - (dy / len) * rEnd;
                  const mx = (p1.x + x2) / 2;
                  const my = (p1.y + y2) / 2;
                  let ang = (Math.atan2(dy, dx) * 180) / Math.PI;
                  if (ang > 90 || ang < -90) ang += 180;
                  return (
                    <g key={e.id} data-edge="1" className={`bloom-edge ${isEdgeSel ? "sel" : isNear ? "near" : ""}`}
                      onClick={(ev) => { ev.stopPropagation(); setSelectedEdge(e); }}>
                      <line x1={p1.x} y1={p1.y} x2={x2} y2={y2} strokeWidth={10} stroke="transparent" />
                      <line x1={p1.x} y1={p1.y} x2={x2} y2={y2}
                        stroke={isEdgeSel ? "#e9d9a6" : isNear ? "#c4d3dc" : "#516e82"}
                        strokeOpacity={isEdgeSel ? 1 : isNear ? 0.8 : 0.38}
                        strokeWidth={isEdgeSel ? 2.2 : isNear ? 1.5 : 1}
                        markerEnd={isEdgeSel || isNear ? "url(#bloom-arrow-hi)" : "url(#bloom-arrow)"} />
                      {showLabels && (isNear || isEdgeSel || data.edges.length <= 75) && (
                        <text x={mx} y={my - 3} transform={`rotate(${ang} ${mx} ${my})`} textAnchor="middle" className="bloom-edge-label">
                          {e.type}
                        </text>
                      )}
                    </g>
                  );
                })}

                {data.nodes.map((n) => {
                  const p = positions[n.id];
                  if (!p) return null;
                  const isFocus = focused?.id === n.id;
                  const isNeighbor = stats.hop1.has(n.id);
                  const r = isFocus ? 20 : n.group === "Waypoint" || n.group === "Leg" ? 11 : 15;
                  const color = GROUP_COLORS[n.group] || "#6e8a9c";
                  return (
                    <g key={n.id} data-node="1" transform={`translate(${p.x} ${p.y})`}
                      className={`bloom-node ${isFocus ? "focus" : ""}`}
                      opacity={!focused || isFocus || isNeighbor || data.nodes.length <= 35 ? 1 : 0.72}
                      onMouseDown={(ev) => startNodeDrag(ev, n.id)}
                      onDoubleClick={(ev) => { ev.stopPropagation(); setMode("ego"); inspectTarget(n.id); }}>
                      {isFocus && <circle r={r + 5} fill="none" stroke="#e9d9a6" strokeWidth={2.5} strokeOpacity={0.9} />}
                      <circle r={r} fill={color} stroke="#0f1d28" strokeWidth={1.8} />
                      <text y={3.5} textAnchor="middle" className="bloom-node-id">
                        {n.id.length > 8 ? n.title.slice(0, 7) : n.id}
                      </text>
                      <text y={r + 12} textAnchor="middle" className="bloom-node-sub">{n.title}</text>
                    </g>
                  );
                })}
              </g>
            </svg>

            <div className="bloom-legend">
              {activeGroups.map((g) => (
                <span key={g}><i style={{ background: GROUP_COLORS[g] }} />{g}</span>
              ))}
            </div>

            <div className="bloom-controls">
              <div className="bloom-zoom">
                <button type="button" onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))} aria-label="Zoom out">−</button>
                <button type="button" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} title="Reset zoom">{Math.round(zoom * 100)}%</button>
                <button type="button" onClick={() => setZoom((z) => Math.min(3.2, Number((z + 0.15).toFixed(2))))} aria-label="Zoom in">+</button>
              </div>
              <select value={layout} onChange={(e) => setLayout(e.target.value)} aria-label="Graph layout">
                <option value="force">Force-directed layout</option>
                <option value="radial">Radial neighborhood</option>
                <option value="cluster">Clustered by type</option>
              </select>
            </div>
          </div>
        </div>

        <aside className="bloom-intel">
          <span className="bloom-kicker">NODE INTELLIGENCE</span>
          <p className="muted small">Click a node to inspect it, double-click to focus its neighborhood, or click a link line to inspect a relationship.</p>

          {focused && (
            <>
              <h3 className="intel-title" style={{ color: GROUP_COLORS[focused.group] || "var(--paper)" }}>{focused.title}</h3>
              <div className="intel-badges">
                <span className="intel-badge" style={{ borderColor: GROUP_COLORS[focused.group] }}>{focused.group}</span>
                <span className="intel-badge">{focused.id}</span>
                <span className="intel-badge">{focused.subtitle}</span>
              </div>

              <div className="intel-stats">
                <div><small>Connections (1-hop)</small><strong>{stats.hop1.size}</strong><span>in current view</span></div>
                <div><small>2-hop reach</small><strong>{stats.hop2.size}</strong><span>{Math.round((100 * stats.hop2.size) / Math.max(1, data.nodes.length - 1))}% of view</span></div>
                <div><small>Outgoing links</small><strong>{stats.outCount}</strong><span>directed out</span></div>
                <div><small>Incoming links</small><strong>{stats.inCount}</strong><span>directed in</span></div>
              </div>

              <dl className="intel-props">
                {data.source === "neo4j" && <div><dt>Data source</dt><dd>Neo4j Aura</dd></div>}
                {Object.entries(focused.properties || {}).slice(0, 8).map(([k, v]) => (
                  <div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div>
                ))}
              </dl>

              <div className="intel-link">
                <span className="bloom-kicker">SELECTED LINK</span>
                {selectedEdge ? (
                  <p>
                    <strong>{selectedEdge.source}</strong> —[{selectedEdge.type}]→ <strong>{selectedEdge.target}</strong>
                    {Object.keys(selectedEdge.properties || {}).length > 0 && (
                      <small className="muted"> · {Object.entries(selectedEdge.properties).map(([k, v]) => `${k}: ${v}`).join(", ")}</small>
                    )}
                  </p>
                ) : <p className="muted small">Click any relationship line on the graph to view its type and properties.</p>}
              </div>

              <div className="intel-neighbors">
                <span className="bloom-kicker">NEIGHBOR TYPES</span>
                <div className="intel-chips">
                  {stats.byType.length ? stats.byType.map(([g, c]) => (
                    <span key={g} className="intel-chip" style={{ borderColor: GROUP_COLORS[g] }}>
                      <i style={{ background: GROUP_COLORS[g] }} />{g}: {c}
                    </span>
                  )) : <span className="muted small">No neighbors in current view.</span>}
                </div>
              </div>

              <details className="cypher-box">
                <summary>Neo4j Cypher query</summary>
                <pre>{data.cypher}</pre>
              </details>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
