"""Application state shared by the routers."""
import hashlib, json, threading, time
from . import config, dispatcher, graph_repo, planner, weather
from .routing import Network
from .scenario import World
from .store import Store


PLAN_VERSION = 4  # raise it when the model changes, so plans stored online by the old model are not reused


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


class Service:
    def __init__(self, store=None, shared=None):
        self.store = store or Store()
        self.shared = shared  # see shared.py; None when running locally
        self.lock = threading.Lock()
        self.reload()

    def reload(self):
        self.graph, self.source, self.warning = graph_repo.load_graph()
        self.day = time.strftime("%Y-%m-%d", time.gmtime())
        self.weather = self._weather_of_the_day() if self.shared else weather.fetch(self.graph["airfields"])
        self.conditions = digest([PLAN_VERSION, config.SOLVER_SECONDS, self.graph, self.weather.samples, self.weather.fields])
        self.network = Network(self.graph, self.weather)
        self.store.save_weather(self.weather.summary(self.graph["airfields"]))
        self._baseline = {}
        self._rule_baseline = {}

    def _weather_of_the_day(self):
        """One forecast per day for all copies of the engine, so they agree and the day's plans can be reused."""
        name = f"weather/{self.day}.json"
        saved = self.shared.get(name)
        if saved:
            return weather.Weather.from_dict(saved)
        fresh = weather.fetch(self.graph["airfields"])
        # the fallback picture is never stored: the next copy should try the live forecast again
        return weather.Weather.from_dict(self.shared.publish(name, fresh.to_dict())) if fresh.live else fresh

    def refresh_if_new_day(self):
        if self.shared and self.day != time.strftime("%Y-%m-%d", time.gmtime()):
            self.reload()

    def _saved(self, *question):
        """(plan id, plan) for a question in today's conditions. Online the id is derived from the question, so any
        copy of the engine finds the same plan; locally there is no id yet and nothing to find."""
        if not self.shared:
            return None, None
        plan_id = digest([self.conditions, *question])[:12]
        return plan_id, self.find_plan(plan_id)

    def _save(self, plan, plan_id):
        plan = self.store.save_plan(plan, plan_id)
        if self.shared:
            published = self.shared.publish(f"plans/{plan_id}.json", plan)
            if published is not plan:  # another copy answered first: everybody uses its plan
                plan = self.store.save_plan(published, plan_id)
        return plan

    def find_plan(self, plan_id):
        plan = self.store.plan(plan_id)
        if not plan and self.shared and plan_id.isalnum():
            plan = self.shared.get(f"plans/{plan_id}.json")
            if plan:
                self.store.save_plan(plan, plan_id)
        return plan

    def world(self, events=(), risk="off", depart_country="", arrive_country=""):
        return World(self.graph, self.network, events, risk, depart_country, arrive_country)

    def baseline(self, risk="off"):
        """The plan with no disruption, for one weather tolerance. Solved once, then reused."""
        with self.lock:
            if risk not in self._baseline:
                plan_id, saved = self._saved([], 0.0, risk, "", "")
                if saved:
                    self._baseline[risk] = saved
                    return saved
                world = self.world((), risk)
                # the dispatcher rule's plan is the starting point, so the optimizer can only improve on it
                result = planner.solve(world, seconds=config.SOLVER_SECONDS * 1.5,
                                       hint=dispatcher.solve(world)["sorties"])
                self._baseline[risk] = self._save(self._package(world, result, 0.0), plan_id)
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
    def _in_filter(world, s):
        return ((not world.depart_country or world.airfields[s["base"]]["country"] == world.depart_country) and
                (not world.arrive_country or world.airfields[s["dest"]]["country"] == world.arrive_country))

    @classmethod
    def _flown(cls, world, sorties, effective_now):
        """Sorties of the normal-day plan that had already started when the disruption hit: they are kept as flown.
        The country filters still apply to them: a flight from or to a country outside the filter is not part of
        this plan, whenever it took off."""
        return [s for s in sorties if s["start_h"] < effective_now and cls._in_filter(world, s)]

    @classmethod
    def _start(cls, world, base, frozen, now):
        """Where the solver starts when re-planning: the better of the dispatcher rule's plan and the rest of the
        normal-day plan (its flights still possible after the disruption). Starting from the rule alone, a re-plan
        with nothing to change lost about 95 t in the time limit; the normal-day plan's flights avoid that."""
        greedy = dispatcher.solve(world, frozen, now)["sorties"]
        rest = [s for s in base["sorties"] if s["start_h"] >= now and cls._in_filter(world, s)
                and world.missions.get((s["tail"], s["dest"]), {}).get("feasible")]
        score = lambda sorties: planner.metrics(world, sorties)["score"]
        return frozen + rest if rest and score(frozen + rest) > score(greedy) else greedy

    def plan(self, events=(), now_hours=0.0, risk="off", depart_country="", arrive_country=""):
        world = self.world(events, risk, depart_country, arrive_country)  # validates the inputs before any solve
        base = self.baseline(risk)
        if not events and not world.depart_country and not world.arrive_country:
            return dict(plan=base, baseline=base)
        # sorties that began before the events are kept as flown
        effective_now = now_hours if events else 0.0
        plan_id, saved = self._saved(sorted(set(events)), float(effective_now), risk, depart_country, arrive_country)
        if saved:
            return dict(plan=saved, baseline=base)
        frozen = self._flown(world, base["sorties"], effective_now) if events else []
        start = self._start(world, base, frozen, effective_now)
        result = planner.solve(world, config.SOLVER_SECONDS, frozen=frozen, now_hours=effective_now, hint=start)
        return dict(plan=self._save(self._package(world, result, effective_now), plan_id), baseline=base)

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
