"""Reads the knowledge graph from Neo4j; falls back to data/graph.json if Neo4j is unreachable."""
import json, logging
from neo4j import GraphDatabase
from . import config

log = logging.getLogger("airbridge")

QUERIES = {
    "airfields": "MATCH (a:Airfield) RETURN properties(a) AS r",
    "waypoints": "MATCH (w:Waypoint) RETURN properties(w) AS r",
    "airspaces": "MATCH (s:Airspace) RETURN properties(s) AS r",
    "zones": "MATCH (z:WeatherZone) RETURN properties(z) AS r",
    "legs": """
        MATCH (l:Leg)-[:FROM]->(a:Point)
        MATCH (l)-[:TO]->(b:Point)
        OPTIONAL MATCH (l)-[:CROSSES]->(x)
        WITH l, a, b, collect(x) AS xs
        RETURN {id: l.id, a: a.id, b: b.id, dist_km: l.dist_km,
                airspaces: [x IN xs WHERE x:Airspace | x.code],
                zones: [x IN xs WHERE x:WeatherZone | x.id]} AS r""",
    "aircraft_types": "MATCH (t:AircraftType) RETURN properties(t) AS r",
    "aircraft": """
        MATCH (b:Airfield)<-[:BASED_AT]-(a:Aircraft)-[:IS_TYPE]->(t:AircraftType)
        RETURN {tail: a.tail, type: t.code, base: b.id} AS r""",
    "cargo": "MATCH (c:Cargo) RETURN properties(c) AS r",
    "stock": "MATCH (a:Airfield)-[s:STOCKS]->(c:Cargo) RETURN {airfield: a.id, cargo: c.code, tonnes: s.tonnes} AS r",
    "needs": "MATCH (a:Airfield)-[n:NEEDS]->(c:Cargo) RETURN {airfield: a.id, cargo: c.code, tonnes: n.tonnes} AS r",
    "events": "MATCH (e:Event) RETURN properties(e) AS r",
    "meta": "MATCH (s:Scenario {id: 'current'}) RETURN properties(s) AS r",
}


def read_neo4j():
    auth = (config.NEO4J_USERNAME, config.NEO4J_PASSWORD)
    with GraphDatabase.driver(config.NEO4J_URI, auth=auth, connection_timeout=10) as driver:
        driver.verify_connectivity()
        with driver.session(database=config.NEO4J_DATABASE) as session:
            graph = {name: [rec["r"] for rec in session.run(q)] for name, q in QUERIES.items()}
    if not graph["legs"] or not graph["airfields"]:
        raise RuntimeError("Neo4j is reachable but empty. Run: npm run seed")
    graph["meta"] = {k: v for k, v in (graph["meta"][0] if graph["meta"] else {}).items() if k != "id"}
    return graph


def load_graph():
    """Returns (graph, source, warning)."""
    warning = "NEO4J_URI is not set"
    if config.NEO4J_URI:
        try:
            return _ordered(read_neo4j()), "neo4j", None
        except Exception as exc:  # the dashboard must stay usable, and must say which source it uses
            warning = str(exc)[:300]
            log.warning("Neo4j unavailable, using local file: %s", warning)
    return _ordered(json.loads(config.GRAPH_JSON.read_text(encoding="utf-8"))), "local file", warning


def _ordered(g):
    """Neo4j returns rows in no fixed order; sort so both sources give the same model."""
    keys = dict(airfields="id", waypoints="id", legs="id", airspaces="code", zones="id",
                aircraft_types="code", aircraft="tail", cargo="code", events="id")
    for name, key in keys.items():
        g[name] = sorted(g[name], key=lambda r: r[key])
    for name in ("stock", "needs"):
        g[name] = sorted(g[name], key=lambda r: (r["airfield"], r["cargo"]))
    order = {"MED": 0, "WAT": 1, "SHE": 2}
    g["cargo"].sort(key=lambda c: order.get(c["code"], 9))
    return g


def bloom_graph(graph, source, mode="domain", center="LGKL", include_legs=False):
    """Build a Neo4j Bloom-style subgraph (nodes + relationships) for the dashboard explorer."""
    nodes = {}
    edges = []

    def add_node(nid, group, title, subtitle, props):
        nodes[nid] = dict(id=nid, group=group, title=title, subtitle=subtitle, properties=props)

    def add_edge(src, dst, rel_type, props=None):
        edges.append(dict(id=f"{src}-{rel_type}-{dst}-{len(edges)}", source=src, target=dst, type=rel_type, properties=props or {}))

    for a in graph["airfields"]:
        add_node(a["id"], "Airfield", a["name"].split(" ")[0], f"{a['icao']} · {a['role']}", a)
    for t in graph["aircraft_types"]:
        add_node(t["code"], "AircraftType", t["code"], t["name"],
                 {k: v for k, v in t.items() if k not in ("pr_payload_t", "pr_range_km")})
    for ac in graph["aircraft"]:
        add_node(ac["tail"], "Aircraft", ac["tail"], ac["type"], ac)
        add_edge(ac["tail"], ac["type"], "IS_TYPE")
        add_edge(ac["tail"], ac["base"], "BASED_AT")
    for c in graph["cargo"]:
        add_node(c["code"], "Cargo", c["name"], f"priority {c['priority']}", c)
    for z in graph["zones"]:
        add_node(z["id"], "WeatherZone", z["name"], f"{z['radius_km']} km radius", z)
    for e in graph["events"]:
        add_node(e["id"], "Event", e["title"], e["type"], e)
        if e["target"] in nodes or any(s["code"] == e["target"] for s in graph["airspaces"]):
            add_edge(e["id"], e["target"], "AFFECTS")

    for t in graph["aircraft_types"]:
        for a in graph["airfields"]:
            if a["runway_m"] >= t["min_runway_m"]:
                add_edge(t["code"], a["id"], "CAN_LAND_AT", {"runway_m": a["runway_m"]})
    # Fuel bases (Sigonella, Malta, Athens, Chania) hold no cargo and no aircraft: what ties them to the rest of the
    # graph is that they refuel the aircraft (REFUELS) and that legs join them directly to other airfields.
    fields = {a["id"]: a for a in graph["airfields"]}
    types = {t["code"]: t for t in graph["aircraft_types"]}
    for ac in graph["aircraft"]:
        for a in graph["airfields"]:
            if a["fuel"] and a["id"] != ac["base"] and a["runway_m"] >= types[ac["type"]]["min_runway_m"]:
                add_edge(a["id"], ac["tail"], "REFUELS")
    for leg in graph["legs"]:
        if leg["a"] in fields and leg["b"] in fields:
            add_edge(leg["a"], leg["b"], "DIRECT_LEG", {"km": leg["dist_km"], "leg": leg["id"]})
    for row in graph["stock"]:
        add_edge(row["airfield"], row["cargo"], "STOCKS", {"tonnes": row["tonnes"]})
    for row in graph["needs"]:
        add_edge(row["airfield"], row["cargo"], "NEEDS", {"tonnes": row["tonnes"]})

    airspace_by_code = {s["code"]: s for s in graph["airspaces"]}
    # Add cleared or event-targeted airspaces in domain view; legs/waypoints when inspecting routing
    for s in graph["airspaces"]:
        if s["cleared"] or any(e["target"] == s["code"] for e in graph["events"]):
            add_node(s["code"], "Airspace", s["name"], f"{s['code']} · {'cleared' if s['cleared'] else 'restricted'}", s)

    if include_legs:
        wp_map = {w["id"]: w for w in graph["waypoints"]}
        # Prioritize legs connected to center so the view stays crisp (~40-70 nodes)
        matching = [l for l in graph["legs"] if l["a"] == center or l["b"] == center
                    or center in l["airspaces"] or center in l["zones"]]
        if not matching:
            matching = [l for l in graph["legs"] if l["a"] in nodes or l["b"] in nodes]
        for leg in matching[:18]:
            for pid in (leg["a"], leg["b"]):
                if pid in wp_map and pid not in nodes:
                    w = wp_map[pid]
                    add_node(pid, "Waypoint", pid, f"{w['lat']}°, {w['lon']}°", w)
            add_node(leg["id"], "Leg", leg["id"], f"{leg['dist_km']} km",
                     {"id": leg["id"], "from": leg["a"], "to": leg["b"], "dist_km": leg["dist_km"]})
            add_edge(leg["id"], leg["a"], "FROM")
            add_edge(leg["id"], leg["b"], "TO")
            for code in leg["airspaces"]:
                if code not in nodes and code in airspace_by_code:
                    s = airspace_by_code[code]
                    add_node(code, "Airspace", s["name"], code, s)
                if code in nodes:
                    add_edge(leg["id"], code, "CROSSES")
            for zid in leg["zones"]:
                if zid in nodes:
                    add_edge(leg["id"], zid, "CROSSES")

    searchable = sorted(
        [{"id": n["id"], "group": n["group"], "title": n["title"], "subtitle": n["subtitle"]} for n in nodes.values()],
        key=lambda n: (n["group"], n["id"]),
    )

    if center not in nodes:
        center = "LGKL" if "LGKL" in nodes else next(iter(nodes))

    if mode == "ego":
        hop1 = {center}
        for e in edges:
            if e["source"] == center:
                hop1.add(e["target"])
            elif e["target"] == center:
                hop1.add(e["source"])
        keep = set(hop1)
        for e in edges:
            if e["source"] in hop1 and e["target"] in hop1:
                keep.add(e["source"]); keep.add(e["target"])
        # If still small, expand one more hop up to ~60 nodes
        if len(keep) < 28:
            for e in edges:
                if e["source"] in hop1 or e["target"] in hop1:
                    keep.add(e["source"]); keep.add(e["target"])
                if len(keep) >= 55:
                    break
        nodes = {k: v for k, v in nodes.items() if k in keep}
        edges = [e for e in edges if e["source"] in nodes and e["target"] in nodes]

    deg = {}
    for e in edges:
        deg[e["source"]] = deg.get(e["source"], 0) + 1
        deg[e["target"]] = deg.get(e["target"], 0) + 1
    for nid, n in nodes.items():
        n["degree"] = deg.get(nid, 0)

    cypher = (
        f"MATCH (n {{id: '{center}'}})-[r*1..2]-(m)\nRETURN n, r, m LIMIT 120"
        if mode == "ego"
        else "MATCH (n)-[r]->(m)\nWHERE NOT n:Waypoint AND NOT n:Leg\nRETURN n, r, m"
    )
    return dict(
        source=source, mode=mode, center=center, cypher=cypher,
        nodes=list(nodes.values()), edges=edges, searchable=searchable,
        totals=dict(airfields=len(graph["airfields"]), waypoints=len(graph["waypoints"]),
                    legs=len(graph["legs"]), airspaces=len(graph["airspaces"]),
                    aircraft=len(graph["aircraft"]), events=len(graph["events"])),
    )
