"""A simple dispatcher rule, the way a planner might work by hand, as a baseline for the optimizer.

Same aircraft, routes, payloads and constraints as the optimizer; only the decisions differ.

Rule: whenever an aircraft is free, send it to the airfield with the most urgent unmet need
(highest priority x severity among cargo its depot still has; nearest airfield breaks ties),
loaded with the most urgent cargo first. If the sortie would end after the crew duty window,
it waits for the next day. If the destination's parking is full, it waits until a spot frees up.
"""
from .planner import DAY, park_interval, weights
from .scenario import STEP_MIN

METHOD = "dispatcher rule"


def solve(world, frozen=(), now_hours=0.0):
    days = world.graph["meta"]["horizon_days"]
    duty = world.graph["meta"]["duty_hours"] * 60 // STEP_MIN
    horizon = DAY * days
    weight = weights(world)
    cargo = sorted(world.cargo, key=lambda c: -c["priority"])
    need = dict(world.needs)
    stock = dict(world.stock)
    parked = {}  # airfield -> list of (from_step, to_step)
    sorties = []

    for s in frozen:
        park_start, size = park_interval(s)
        parked.setdefault(s["dest"], []).append((park_start, park_start + size))
        for c, t in s["loads"].items():
            need[s["dest"], c] = need.get((s["dest"], c), 0) - t
            stock[s["base"], c] = stock.get((s["base"], c), 0) - t
        sorties.append(dict(s, frozen=True))

    now = int(now_hours * 60 // STEP_MIN)
    free = {}
    for ac in world.graph["aircraft"]:
        if ac["tail"] in world.down:
            continue
        ends = [int(round(s["end_h"] * 60 / STEP_MIN)) for s in frozen if s["tail"] == ac["tail"]]
        free[ac["tail"]] = max([now] + ends)
    fleet = {ac["tail"]: ac for ac in world.graph["aircraft"]}

    def parking_ok(dest, a, b):
        stays = parked.get(dest, [])
        return all(sum(x <= t < y for x, y in stays) < world.airfields[dest]["parking"] for t in range(a, b))

    def place(m, start):
        """Earliest start >= start that fits a duty window and the parking; None if beyond the horizon."""
        while start < horizon:
            day = start // DAY
            if start < day * DAY:
                start = day * DAY
            if start + m["duration_steps"] > day * DAY + duty:
                start = (day + 1) * DAY
                continue
            a = start + m["unload_from_steps"]
            if parking_ok(m["dest"], a, a + m["unload_steps"]):
                return start
            start += 1
        return None

    while free:
        tail = min(free, key=lambda t: (free[t], t))
        base = fleet[tail]["base"]
        options = []
        for d in world.relief:
            m = world.missions[tail, d]
            if not m["feasible"]:
                continue
            urgent = [weight[d, c["code"]] for c in cargo
                      if need.get((d, c["code"]), 0) > 0 and stock.get((base, c["code"]), 0) > 0]
            if urgent:
                options.append((-max(urgent), m["duration_steps"], d))
        if not options:
            del free[tail]
            continue
        _, _, dest = min(options)
        m = world.missions[tail, dest]
        start = place(m, free[tail])
        if start is None:
            del free[tail]
            continue

        loads, room = {}, m["payload_t"]
        for c in cargo:
            t = max(0, min(room, need.get((dest, c["code"]), 0), stock.get((base, c["code"]), 0)))
            loads[c["code"]] = t
            room -= t
        for c, t in loads.items():
            need[dest, c] -= t
            stock[base, c] -= t
        a = start + m["unload_from_steps"]
        parked.setdefault(dest, []).append((a, a + m["unload_steps"]))
        free[tail] = start + m["duration_steps"]

        h = start * STEP_MIN / 60
        takeoff = h + m["load_min"] / 60
        arrive = takeoff + m["out_hours"]
        sorties.append(dict(
            tail=tail, type=m["type"], base=base, dest=dest, frozen=False,
            start_h=round(h, 3), takeoff_h=round(takeoff, 3), arrive_h=round(arrive, 3),
            leave_h=round(arrive + m["offload_min"] / 60, 3), end_h=round(h + m["duration_steps"] * STEP_MIN / 60, 3),
            park_start=a, park_steps=m["unload_steps"],
            loads=loads, tonnes=sum(loads.values()), payload_t=m["payload_t"], refuel_at=m["refuel_at"],
            flight_hours=m["flight_hours"], distance_km=m["distance_km"], fuel_t=m["fuel_t"],
            max_risk=m["max_risk"], risky_km=m["risky_km"], out_path=m["out_path"], back_path=m["back_path"]))

    sorties.sort(key=lambda s: (s["start_h"], s["tail"]))
    for i, s in enumerate(sorties, 1):
        s["id"] = f"R{i:02d}"
    return dict(sorties=sorties, solver=dict(status=METHOD, gap_pct=None, seconds=0))
