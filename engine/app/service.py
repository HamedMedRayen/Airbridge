"""Application state shared by the routers."""
import json, threading
from . import config, dispatcher, graph_repo, planner, weather
from .routing import Network
from .scenario import World
from .store import Store


class Service:
    def __init__(self, store=None):
        self.store = store or Store()
        self.lock = threading.Lock()
        self.reload()

    def reload(self):
        self.graph, self.source, self.warning = graph_repo.load_graph()
        self.weather = weather.fetch(self.graph["airfields"])
        self.network = Network(self.graph, self.weather)
        self.store.save_weather(self.weather.summary(self.graph["airfields"]))
        self._baseline = {}
        self._rule_baseline = {}

    def world(self, events=(), risk="off", depart_country="", arrive_country=""):
        return World(self.graph, self.network, events, risk, depart_country, arrive_country)

    def baseline(self, risk="off"):
        """The plan with no disruption, for one weather tolerance. Solved once, then reused."""
        with self.lock:
            if risk not in self._baseline:
                world = self.world((), risk)
                # the dispatcher rule's plan is the starting point, so the optimizer can only improve on it
                result = planner.solve(world, seconds=config.SOLVER_SECONDS * 1.5,
                                       hint=dispatcher.solve(world)["sorties"])
                self._baseline[risk] = self.store.save_plan(self._package(world, result, 0.0))
            return self._baseline[risk]

    def _package(self, world, result, now_hours, method="optimizer"):
        return dict(events=[e["id"] for e in world.events], now_hours=now_hours, risk=world.risk, method=method,
                    depart_country=world.depart_country, arrive_country=world.arrive_country,
                    sorties=result["sorties"], solver=result["solver"],
                    metrics=planner.metrics(world, result["sorties"]),
                    missions=[{k: v for k, v in m.items() if k not in ("out_path", "back_path")}
                              for m in world.missions.values()],
                    airfields=list(world.airfields.values()),
                    weather_fields={a: dict(risk=round(self.weather.field(a)["risk"], 2), cause=self.weather.field(a)["cause"])
                                    for a in world.airfields})

    @staticmethod
    def _flown(world, sorties, effective_now):
        """Sorties of the normal-day plan that had already started when the disruption hit: they are kept as flown.
        The country filters still apply to them: a flight from or to a country outside the filter is not part of
        this plan, whenever it took off."""
        def in_filter(s):
            return ((not world.depart_country or world.airfields[s["base"]]["country"] == world.depart_country) and
                    (not world.arrive_country or world.airfields[s["dest"]]["country"] == world.arrive_country))
        return [s for s in sorties if s["start_h"] < effective_now and in_filter(s)]

    def plan(self, events=(), now_hours=0.0, risk="off", depart_country="", arrive_country=""):
        world = self.world(events, risk, depart_country, arrive_country)  # validates the inputs before any solve
        base = self.baseline(risk)
        if not events and not world.depart_country and not world.arrive_country:
            return dict(plan=base, baseline=base)
        # sorties that began before the events are kept as flown
        effective_now = now_hours if events else 0.0
        frozen = self._flown(world, base["sorties"], effective_now) if events else []
        start = dispatcher.solve(world, frozen, effective_now)["sorties"]
        result = planner.solve(world, config.SOLVER_SECONDS, frozen=frozen, now_hours=effective_now, hint=start)
        return dict(plan=self.store.save_plan(self._package(world, result, effective_now)), baseline=base)

    def price(self, events, now_hours=0.0, risk="off", depart_country="", arrive_country=""):
        """What each disruption costs on its own, and what they cost together."""
        base = self.baseline(risk)["metrics"]
        rows = []
        titles = {e["id"]: e["title"] for e in self.graph["events"]}
        groups = [[e] for e in events] + ([list(events)] if len(events) > 1 else [])
        for group in groups:
            m = self.plan(group, now_hours, risk, depart_country, arrive_country)["plan"]["metrics"]
            rows.append(dict(
                events=group, title=titles[group[0]] if len(group) == 1 else "All together",
                delivered_lost_t=base["delivered_t"] - m["delivered_t"],
                score_lost_pct=round(100 * (base["score"] - m["score"]) / max(base["score"], 1), 1),
                extra_fuel_per_t=round(m["fuel_t"] / max(m["delivered_t"], 1) - base["fuel_t"] / max(base["delivered_t"], 1), 3)))
        return rows

    def risk_cost(self):
        """What each weather tolerance costs in delivered tonnes, with no other disruption."""
        rows = []
        for mode in weather.MODES:
            m = self.baseline(mode)["metrics"]
            rows.append(dict(risk=mode, label=weather.MODES[mode]["label"], delivered_t=m["delivered_t"],
                             medical_t=m["medical_t"], risky_km=m["risky_km"], risky_sorties=m["risky_sorties"],
                             max_risk=m["max_risk"]))
        return rows

    def rule_plan(self, events=(), now_hours=0.0, risk="off", depart_country="", arrive_country=""):
        """The dispatcher rule on the same scenario. When replanning, it starts from the same sorties
        already flown as the optimizer, so only the decisions taken after the disruption differ."""
        world = self.world(events, risk, depart_country, arrive_country)
        if risk not in self._rule_baseline:
            base_world = self.world((), risk)
            self._rule_baseline[risk] = self._package(base_world, dispatcher.solve(base_world), 0.0, dispatcher.METHOD)
        if not events and not world.depart_country and not world.arrive_country:
            return self._rule_baseline[risk]
        effective_now = now_hours if events else 0.0
        frozen = self._flown(world, self.baseline(risk)["sorties"], effective_now) if events else []
        return self._package(world, dispatcher.solve(world, frozen, effective_now), effective_now, dispatcher.METHOD)

    def versus_rule(self, plan):
        """Optimizer plan against the dispatcher rule on exactly the same scenario."""
        rule = self.rule_plan(
            plan["events"], plan["now_hours"], plan.get("risk", "off"),
            plan.get("depart_country", ""), plan.get("arrive_country", ""),
        )
        a, b = plan["metrics"], rule["metrics"]
        gain = lambda k: a[k] - b[k]
        return dict(rule=rule, gain=dict(
            delivered_t=gain("delivered_t"), medical_t=gain("medical_t"), day1_t=gain("delivered_day1_t"),
            score_pct=round(100 * (a["score"] - b["score"]) / max(b["score"], 1), 1),
            sorties=gain("sorties"),
            fuel_per_t=round(a["fuel_t"] / max(a["delivered_t"], 1) - b["fuel_t"] / max(b["delivered_t"], 1), 3)))
