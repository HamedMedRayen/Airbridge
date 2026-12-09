"""Shortest paths on the leg network (Dijkstra and Bellman-Ford).

Leg weight = flight hours (wind-corrected) x (1 + penalty x weather risk).
Legs above the risk limit, or crossing a closed airspace or storm zone, are removed.
"""
import heapq, math, time

INF = float("inf")
SAMPLES = (0.0, 0.25, 0.5, 0.75, 1.0)


class Network:
    def __init__(self, graph, weather):
        self.points = {p["id"]: p for p in graph["airfields"] + graph["waypoints"]}
        self.weather = weather
        self.legs = []
        for leg in graph["legs"]:
            a, b = self.points[leg["a"]], self.points[leg["b"]]
            la, lb = math.radians(a["lat"]), math.radians(b["lat"])
            dlon = math.radians(b["lon"] - a["lon"])
            bearing = math.atan2(math.sin(dlon) * math.cos(lb),
                                 math.cos(la) * math.sin(lb) - math.sin(la) * math.cos(lb) * math.cos(dlon))
            east, north = weather.vector((a["lat"] + b["lat"]) / 2, (a["lon"] + b["lon"]) / 2)
            along = east * math.sin(bearing) + north * math.cos(bearing)  # tailwind when positive
            cross = east * math.cos(bearing) - north * math.sin(bearing)
            risk = max(weather.risk(a["lat"] + (b["lat"] - a["lat"]) * t, a["lon"] + (b["lon"] - a["lon"]) * t)[0]
                       for t in SAMPLES)
            self.legs.append((leg["a"], leg["b"], leg["dist_km"], along, cross,
                              frozenset(leg["airspaces"]), frozenset(leg["zones"]), round(risk, 3)))
        self._cache = {}

    def adjacency(self, tas, closed_airspaces, closed_zones, mode):
        """Entries: (neighbour, routing weight, km, flight hours, risk)."""
        key = (tas, closed_airspaces, closed_zones, mode["limit"], mode["penalty"])
        if key not in self._cache:
            adj = {p: [] for p in self.points}
            for a, b, d, along, cross, spaces, zones, risk in self.legs:
                if spaces & closed_airspaces or zones & closed_zones or risk > mode["limit"]:
                    continue
                air = math.sqrt(max(tas * tas - cross * cross, 1.0))  # speed left after crab angle
                factor = 1 + mode["penalty"] * risk
                there, back = d / max(air + along, 100.0), d / max(air - along, 100.0)
                adj[a].append((b, there * factor, d, there, risk))
                adj[b].append((a, back * factor, d, back, risk))
            self._cache[key] = adj
        return self._cache[key]


def _path(prev, src, dst):
    path = [dst]
    while path[-1] != src:
        path.append(prev[path[-1]])
    return path[::-1]


def dijkstra(adj, src, dst):
    """Valid because every leg weight is positive."""
    best, prev, done = {src: 0.0}, {}, set()
    heap, relaxations = [(0.0, src)], 0
    while heap:
        cost, u = heapq.heappop(heap)
        if u in done:
            continue
        done.add(u)
        if u == dst:
            break
        for v, w, *_ in adj[u]:
            relaxations += 1
            if cost + w < best.get(v, INF):
                best[v], prev[v] = cost + w, u
                heapq.heappush(heap, (cost + w, v))
    if dst not in best:
        return None
    path = _path(prev, src, dst)
    return dict(path=path, cost=best[dst], settled=len(done), relaxations=relaxations, **stats(adj, path))


def bellman_ford(adj, src, dst):
    """Classic V-1 rounds with early stop; also detects negative cycles."""
    best, prev, relaxations = {src: 0.0}, {}, 0
    edges = [(u, v, w) for u, out in adj.items() for v, w, *_ in out]
    rounds = 0
    for rounds in range(1, len(adj)):
        changed = False
        for u, v, w in edges:
            relaxations += 1
            if u in best and best[u] + w < best.get(v, INF) - 1e-12:
                best[v], prev[v], changed = best[u] + w, u, True
        if not changed:
            break
    else:
        if any(u in best and best[u] + w < best.get(v, INF) - 1e-9 for u, v, w in edges):
            raise ValueError("negative cycle")
    if dst not in best:
        return None
    path = _path(prev, src, dst)
    return dict(path=path, cost=best[dst], rounds=rounds, relaxations=relaxations, **stats(adj, path))


def stats(adj, path):
    """Real flight hours, distance and weather exposure along a path."""
    hours = km = max_risk = risky_km = 0.0
    for u, v in zip(path, path[1:]):
        _, _, d, h, r = min((e for e in adj[u] if e[0] == v), key=lambda e: e[1])
        hours, km, max_risk = hours + h, km + d, max(max_risk, r)
        risky_km += d if r >= 0.4 else 0.0
    return dict(hours=hours, km=km, max_risk=round(max_risk, 2), risky_km=round(risky_km))


def timed(fn, *args):
    start = time.perf_counter()
    result = fn(*args)
    return result, round((time.perf_counter() - start) * 1000, 2)
