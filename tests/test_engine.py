"""Checks that every plan respects the model's constraints. Run: pytest tests"""
import itertools, json, sys
from pathlib import Path
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import os
os.environ["NEO4J_URI"] = ""
os.environ["LIVE_WIND"] = "0"
os.environ["SOLVER_SECONDS"] = "6"
from app import config, planner, routing
from app.service import Service
from app.store import Store


@pytest.fixture(scope="module")
def service():
    return Service(Store(":memory:"))


def check(service, plan):
    world = service.world(plan["events"], plan["risk"])
    sorties = plan["sorties"]
    duty = world.graph["meta"]["duty_hours"]
    for s in sorties:
        m = world.missions[s["tail"], s["dest"]]
        if not s["frozen"]:
            assert m["feasible"], m.get("reason")
            assert s["max_risk"] <= world.mode["limit"] + 1e-9 or s["max_risk"] <= world.mode["field_limit"], "flew above the weather limit"
            assert s["tonnes"] <= m["payload_t"]
            assert s["tail"] not in world.down or s["start_h"] < plan["now_hours"]
            assert s["start_h"] >= plan["now_hours"] - 1e-6
            day = int(s["start_h"] // 24)
            assert s["end_h"] <= day * 24 + duty + 1e-6, "sortie outside crew duty window"
    for tail, group in itertools.groupby(sorted(sorties, key=lambda s: (s["tail"], s["start_h"])), key=lambda s: s["tail"]):
        group = list(group)
        for a, b in zip(group, group[1:]):
            assert b["start_h"] >= a["end_h"] - 1e-6, f"{tail} flies two sorties at once"
    got, used = {}, {}
    for s in sorties:
        for c, t in s["loads"].items():
            got[s["dest"], c] = got.get((s["dest"], c), 0) + t
            used[s["base"], c] = used.get((s["base"], c), 0) + t
    for k, t in got.items():
        assert t <= world.needs.get(k, 0), f"over-delivered {k}"
    for k, t in used.items():
        assert t <= world.stock.get(k, 0), f"depot {k} overdrawn"
    for dest, field in world.airfields.items():
        stays = [(s["arrive_h"], s["leave_h"]) for s in sorties if s["dest"] == dest]
        for t, _ in stays:
            assert sum(a <= t + 1e-6 < b for a, b in stays) <= field["parking"], f"parking full at {dest}"


def test_dijkstra_equals_bellman_ford(service):
    from app.weather import MODES
    adj = service.network.adjacency(750, frozenset(), frozenset(), MODES["balanced"])
    for dst in ("LGKL", "LGIR", "LGST"):
        d, b = routing.dijkstra(adj, "LFMI", dst), routing.bellman_ford(adj, "LFMI", dst)
        assert d["hours"] == pytest.approx(b["hours"], rel=1e-9)


def test_short_runway_blocks_a400m(service):
    world = service.world(["runway_kalamata"])
    assert not world.missions["ATLAS-01", "LGKL"]["feasible"]
    assert world.missions["CASA-01", "LGKL"]["feasible"]


def test_baseline_respects_constraints(service):
    plan = service.baseline()
    check(service, plan)
    assert plan["metrics"]["delivered_t"] > 0.8 * plan["metrics"]["needed_t"]


@pytest.mark.parametrize("events", [["ionian_storm"], ["italy_airspace"], ["atlas02_down"], ["crete_medical"],
                                    ["runway_kalamata", "ionian_storm", "italy_airspace", "atlas02_down", "crete_medical"]])
def test_replan_respects_constraints(service, events):
    plan = service.plan(events, now_hours=6)["plan"]
    check(service, plan)
    frozen = [s for s in plan["sorties"] if s["frozen"]]
    assert all(s["start_h"] < 6 for s in frozen)


@pytest.mark.parametrize("risk", ["balanced", "cautious"])
def test_weather_tolerance(service, risk):
    from app.weather import MODES
    mode = MODES[risk]
    world = service.world((), risk)
    for m in world.missions.values():
        if m["feasible"]:
            assert m["max_risk"] <= max(mode["limit"], mode["field_limit"])
        wx = service.weather.field(m["dest"])["risk"]
        if wx > mode["field_limit"]:
            assert not m["feasible"]  # closed by weather, or already by runway length
    plan = service.plan(["runway_kalamata"], 6, risk)["plan"]
    check(service, plan)


def test_caution_trades_tonnes_for_safety(service):
    off, cautious = service.baseline("off")["metrics"], service.baseline("cautious")["metrics"]
    assert cautious["risky_km"] < off["risky_km"]
    assert cautious["max_risk"] <= 0.55


@pytest.mark.parametrize("events,now", [([], 0), (["runway_kalamata", "atlas02_down"], 6), (["ionian_storm"], 14)])
def test_dispatcher_rule_respects_constraints(service, events, now):
    plan = service.plan(events, now)["plan"]
    rule = service.rule_plan(events, now)
    rule["now_hours"] = now
    check(service, rule)
    # the optimizer starts from the rule's plan, so it never scores lower on the same starting point
    assert plan["metrics"]["score"] >= rule["metrics"]["score"] - 1


def test_frozen_parking_step_boundary_is_feasible(service):
    from app import planner
    world = service.world(["runway_kalamata"], "cautious")
    frozen = [
        dict(id="S01", tail="ATLAS-01", base="LFMI", dest="LGKL", start_h=0.0, arrive_h=3.668, leave_h=4.668,
             end_h=6.5, park_start=23, park_steps=6, loads={"MED": 20, "WAT": 0, "SHE": 0}),
        dict(id="S02", tail="ATLAS-02", base="LFMI", dest="LGKL", start_h=0.0, arrive_h=3.668, leave_h=4.668,
             end_h=6.5, park_start=23, park_steps=6, loads={"MED": 20, "WAT": 0, "SHE": 0}),
        dict(id="S05", tail="CASA-01", base="LGEL", dest="LGKL", start_h=2.167, arrive_h=3.287, leave_h=3.787,
             end_h=5.0, park_start=20, park_steps=3, loads={"MED": 5, "WAT": 0, "SHE": 0}),
    ]
    res = planner.solve(world, seconds=2.0, frozen=frozen, now_hours=6.0)
    assert res["solver"]["status"] in ("optimal", "feasible")
    frozen_legacy = [{k: v for k, v in s.items() if k not in ("park_start", "park_steps")} for s in frozen]
    res_legacy = planner.solve(world, seconds=2.0, frozen=frozen_legacy, now_hours=6.0)
    assert res_legacy["solver"]["status"] in ("optimal", "feasible")


def test_bloom_graph_returns_nodes_and_edges(service):
    from app import graph_repo
    ego = graph_repo.bloom_graph(service.graph, service.source, mode="ego", center="LGKL", include_legs=True)
    assert ego["center"] == "LGKL"
    assert any(n["id"] == "LGKL" for n in ego["nodes"])
    assert len(ego["edges"]) > 0
    domain = graph_repo.bloom_graph(service.graph, service.source, mode="domain")
    assert len(domain["nodes"]) >= 25


def test_country_filters_limit_bases_and_destinations(service):
    fr_plan = service.plan([], 0, "off", depart_country="FR", arrive_country="GR")["plan"]
    assert fr_plan["sorties"]
    assert all(s["base"] == "LFMI" for s in fr_plan["sorties"])
    assert all(s["tail"].startswith("ATLAS-") for s in fr_plan["sorties"])
    empty_plan = service.plan([], 0, "off", depart_country="FR", arrive_country="IT")["plan"]
    assert empty_plan["sorties"] == []
    assert empty_plan["metrics"]["needed_t"] == 0


def test_country_filters_also_apply_to_flights_already_flown(service):
    # with a disruption, flights that started before it are kept; the filters must still hold for them
    plan = service.plan(["ionian_storm"], 6, "off", depart_country="FR")["plan"]
    assert any(s.get("frozen") for s in plan["sorties"])
    assert all(s["base"] == "LFMI" for s in plan["sorties"])
    gr = service.plan(["ionian_storm"], 6, "off", arrive_country="GR")["plan"]
    fields = {a["id"]: a for a in service.graph["airfields"]}
    assert all(fields[s["dest"]]["country"] == "GR" for s in gr["sorties"])
    rule = service.rule_plan(["ionian_storm"], 6, "off", depart_country="FR")
    assert all(s["base"] == "LFMI" for s in rule["sorties"])


class FakeShared:
    """Stands in for the online storage: one dict seen by several copies of the engine."""
    def __init__(self):
        self.files = {}

    def get(self, name):
        return json.loads(self.files[name]) if name in self.files else None

    def publish(self, name, value):
        if name in self.files:
            return self.get(name)
        self.files[name] = json.dumps(value)
        return value


def test_two_online_copies_share_plans_and_do_not_solve_twice(monkeypatch):
    monkeypatch.setattr(config, "SOLVER_SECONDS", 1.0)
    shared = FakeShared()
    one, two = Service(Store(":memory:"), shared), Service(Store(":memory:"), shared)
    first = one.plan(["runway_kalamata"], 6)
    monkeypatch.setattr(planner, "solve", lambda *a, **k: pytest.fail("the second copy solved again"))
    assert two.find_plan(first["plan"]["id"])["metrics"] == first["plan"]["metrics"]
    again = two.plan(["runway_kalamata"], 6)
    assert again["plan"]["id"] == first["plan"]["id"] and again["baseline"]["id"] == first["baseline"]["id"]
    assert two.find_plan("nosuchplan") is None and two.find_plan("../weather/x") is None


@pytest.mark.parametrize("risk", ["balanced", "cautious"])
def test_refuel_stops_respect_the_airfield_weather_limit(service, risk):
    """A fogged-in fuel base is as closed as a fogged-in destination."""
    from app.scenario import World
    from app.weather import Weather
    w = service.weather
    fields = dict(w.fields)
    for f in ("LICZ", "LMML", "LGAV", "LGSA"):
        fields[f] = dict(risk=1.0, cause="low visibility")
    fogged = Weather(w.samples, fields, w.source, w.live)
    world = World(service.graph, routing.Network(service.graph, fogged), (), risk)
    for m in world.missions.values():
        if m["feasible"]:
            assert m["refuel_at"] not in ("LICZ", "LMML", "LGAV", "LGSA"), m


def test_missions_keep_the_weather_blind_route_for_comparison(service):
    world = service.world((), "cautious")
    for m in world.missions.values():
        if m["feasible"]:
            assert m["fast_out_hours"] <= m["out_hours"] + 1e-6  # the weather-blind route is never slower
            assert m["out_max_risk"] <= world.mode["limit"]


def test_fuel_bases_are_linked_in_the_bloom_graph(service):
    from app import graph_repo
    for center in ("LICZ", "LMML"):
        g = graph_repo.bloom_graph(service.graph, service.source, mode="ego", center=center)
        types = {e["type"] for e in g["edges"] if center in (e["source"], e["target"])}
        assert {"REFUELS", "DIRECT_LEG", "CAN_LAND_AT"} <= types, (center, types)
        assert any(e["source"] == center for e in g["edges"]), f"{center} has no outgoing link"
        assert any(e["target"] == center for e in g["edges"]), f"{center} has no incoming link"


def test_validation_results_are_served_and_consistent():
    from app.routers import scenario as scenario_router
    v = scenario_router.validation()
    s = v["weather"]["summary"]["balanced"]
    assert s["days_closed_confirmed"] <= s["days_closed"] <= s["airfield_days"]
    assert 0 <= s["hourly"]["pod"] <= 1 and 0 <= s["hourly"]["far"] <= 1
    assert v["routing"]["dijkstra_equals_bellman_ford"] == v["routing"]["pairs"]


def test_replanning_starts_from_the_normal_day_plan_when_it_is_better(service):
    """A demand surge leaves every planned flight possible: the solver must start from them, not from the rule."""
    from app import dispatcher, planner as pl
    base = service.baseline("off")
    world = service.world(["crete_medical"], "off")
    frozen = service._flown(world, base["sorties"], 6.0)
    start = service._start(world, base, frozen, 6.0)
    rest = [s for s in base["sorties"] if s["start_h"] >= 6.0]
    assert start == frozen + rest
    greedy = dispatcher.solve(world, frozen, 6.0)["sorties"]
    assert pl.metrics(world, start)["score"] >= pl.metrics(world, greedy)["score"]
