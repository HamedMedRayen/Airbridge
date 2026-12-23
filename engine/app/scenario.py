"""Applies events to the base graph and derives every feasible (aircraft, destination) mission."""
from . import routing
from .weather import MODES

RESERVE_KM = 500          # fuel reserve expressed as still-air distance
REFUEL_MIN = 60
STEP_MIN = 10             # planning time step


def interp(x, xs, ys):
    """Payload available for a required range: ys falls as xs rises."""
    pts = sorted(zip(xs, ys))
    if x <= pts[0][0]:
        return pts[0][1]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return 0.0


class World:
    """The scenario as it looks once the chosen events have happened."""

    def __init__(self, graph, network, event_ids=(), risk="off", depart_country="", arrive_country=""):
        if risk not in MODES:
            raise ValueError(f"unknown weather risk option: {risk}")
        self.graph, self.network = graph, network
        self.risk, self.mode = risk, MODES[risk]
        self.depart_country = (depart_country or "").strip().upper()
        self.arrive_country = (arrive_country or "").strip().upper()
        catalogue = {e["id"]: e for e in graph["events"]}
        unknown = set(event_ids) - set(catalogue)
        if unknown:
            raise ValueError(f"unknown events: {sorted(unknown)}")
        self.events = [catalogue[i] for i in sorted(set(event_ids))]

        self.airfields = {a["id"]: dict(a) for a in graph["airfields"]}
        self.types = {t["code"]: t for t in graph["aircraft_types"]}
        self.cargo = graph["cargo"]
        self.needs = {(n["airfield"], n["cargo"]): n["tonnes"] for n in graph["needs"]}
        self.stock = {(n["airfield"], n["cargo"]): n["tonnes"] for n in graph["stock"]}
        self.down = set()
        self.closed_by_event, storms = set(), set()
        for e in self.events:
            if e["type"] == "RUNWAY_DAMAGE":
                self.airfields[e["target"]]["runway_m"] = e["value"]
            elif e["type"] == "AIRSPACE_CLOSED":
                self.closed_by_event.add(e["target"])
            elif e["type"] == "STORM":
                storms.add(e["target"])
            elif e["type"] == "AIRCRAFT_DOWN":
                self.down.add(e["target"])
            elif e["type"] == "DEMAND_SURGE":
                key = (e["target"], "MED")
                self.needs[key] = self.needs.get(key, 0) + e["value"]
        self.storms = frozenset(storms)
        self.not_cleared = {s["code"] for s in graph["airspaces"] if not s["cleared"]}
        if self.arrive_country:
            self.needs = {k: v for k, v in self.needs.items()
                          if self.airfields[k[0]]["country"] == self.arrive_country}
        if self.depart_country:
            for ac in graph["aircraft"]:
                if self.airfields[ac["base"]]["country"] != self.depart_country:
                    self.down.add(ac["tail"])
        self.relief = sorted({a for a, _ in self.needs})
        self.missions = {(ac["tail"], d): self.mission(ac, d) for ac in graph["aircraft"] for d in self.relief}

    def closed_for(self, base):
        home = self.airfields[base]["country"]
        return frozenset(self.not_cleared | {c for c in self.closed_by_event if c != home})

    def adjacency(self, t, base):
        return self.network.adjacency(t["cruise_kmh"], self.closed_for(base), self.storms, self.mode)

    def coords(self, path):
        return [[self.network.points[p]["lon"], self.network.points[p]["lat"]] for p in path]

    def mission(self, aircraft, dest):
        t, base = self.types[aircraft["type"]], aircraft["base"]
        field = self.airfields[dest]
        result = dict(tail=aircraft["tail"], type=t["code"], base=base, dest=dest, feasible=False)
        if field["runway_m"] < t["min_runway_m"]:
            result["reason"] = (f"runway too short: {field['name']} has {field['runway_m']} m, "
                                f"{t['code']} needs {t['min_runway_m']} m")
            return result
        wx = self.network.weather.field(dest)
        if wx["risk"] > self.mode["field_limit"]:
            result["reason"] = (f"weather at {field['name']} above tolerance: {wx['cause']}, "
                                f"risk {wx['risk']:.2f} for a limit of {self.mode['field_limit']:.2f}")
            return result
        adj = self.adjacency(t, base)
        out = routing.dijkstra(adj, base, dest)
        if not out:
            result["reason"] = ("no route through cleared airspace within the weather tolerance"
                                if self.risk != "off" else "no route through cleared airspace")
            return result

        options = []
        # a refuelling stop is an airfield like any other: it must take the aircraft and be inside the weather tolerance
        stops = [None] + [f for f, a in self.airfields.items()
                          if a["fuel"] and f != base and a["runway_m"] >= t["min_runway_m"]
                          and self.network.weather.field(f)["risk"] <= self.mode["field_limit"]]
        for stop in stops:
            first = routing.dijkstra(adj, dest, stop or base)
            second = routing.dijkstra(adj, stop, base) if stop else None
            if not first or (stop and not second):
                continue
            # still-air distance flown before the next chance to refuel
            required = (out["hours"] + first["hours"]) * t["cruise_kmh"] + RESERVE_KM
            payload = int(min(t["max_payload_t"], interp(required, t["pr_range_km"], t["pr_payload_t"])))
            if payload < 1:
                continue
            back_hours = first["hours"] + (second["hours"] if second else 0)
            back_path = first["path"] + (second["path"][1:] if second else [])
            minutes = (t["load_min"] + out["hours"] * 60 + t["offload_min"] + back_hours * 60
                       + (REFUEL_MIN if stop else 0))
            options.append((payload / minutes, payload, minutes, stop, back_hours, back_path, first, second))
        if not options:
            result["reason"] = "out of range, even with a refuelling stop"
            return result

        _, payload, minutes, stop, back_hours, back_path, first, second = max(options, key=lambda o: o[0])
        flight_hours = out["hours"] + back_hours
        # the route the aircraft would fly if weather were ignored: the difference is what the safety level costs
        if self.risk == "off":
            fast = out
        else:
            fast_adj = self.network.adjacency(t["cruise_kmh"], self.closed_for(base), self.storms, MODES["off"])
            fast = routing.dijkstra(fast_adj, base, dest) or out
        result.update(
            feasible=True, payload_t=payload, refuel_at=stop,
            out_hours=round(out["hours"], 3), back_hours=round(back_hours, 3),
            flight_hours=round(flight_hours, 2),
            distance_km=round(out["km"] + first["km"] + (second["km"] if second else 0)),
            max_risk=max(out["max_risk"], first["max_risk"], second["max_risk"] if second else 0, wx["risk"],
                         self.network.weather.field(stop)["risk"] if stop else 0),
            risky_km=out["risky_km"] + first["risky_km"] + (second["risky_km"] if second else 0),
            field_risk=round(wx["risk"], 2),
            out_max_risk=out["max_risk"], fast_out_hours=round(fast["hours"], 3), fast_out_max_risk=fast["max_risk"],
            fuel_t=round(flight_hours * t["fuel_burn_tph"], 1),
            duration_steps=int(-(-minutes // STEP_MIN)),
            # the parking slot covers the whole real stay: from the step the aircraft lands in to the step it leaves in
            unload_from_steps=int((t["load_min"] + out["hours"] * 60) // STEP_MIN),
            unload_steps=int(-(-(t["load_min"] + out["hours"] * 60 + t["offload_min"]) // STEP_MIN))
            - int((t["load_min"] + out["hours"] * 60) // STEP_MIN),
            load_min=t["load_min"], offload_min=t["offload_min"],
            out_path=self.coords(out["path"]), back_path=self.coords(back_path),
        )
        return result
