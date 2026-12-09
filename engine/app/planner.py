"""Sortie scheduling and cargo loading as a CP-SAT model (OR-Tools).

Decisions   which destination each sortie serves, when it starts, what it carries
Objective   maximise priority x severity x tonnes (later deliveries count 30 % less), minus fuel
Constraints payload-range, runway, airspace, crew duty window, parking, demand, depot stock
"""
from ortools.sat.python import cp_model
from .scenario import STEP_MIN

DAY = 24 * 60 // STEP_MIN
LATE_FACTOR = 0.7


def weights(world):
    prio = {c["code"]: c["priority"] for c in world.cargo}
    return {(d, c): int(round(prio[c] * world.airfields[d]["severity"] * 10)) for (d, c) in world.needs}


def park_interval(sortie):
    """Step-aligned (start_step, duration_steps) for a sortie's parking occupancy."""
    if "park_start" in sortie and "park_steps" in sortie:
        return sortie["park_start"], sortie["park_steps"]
    start = int(round(sortie["start_h"] * 60 / STEP_MIN))
    unload = int(-(-round((sortie["arrive_h"] - sortie["start_h"]) * 60, 6) // STEP_MIN))
    size = max(1, int(-(-round((sortie["leave_h"] - sortie["arrive_h"]) * 60, 6) // STEP_MIN)))
    return start + unload, size


def solve(world, seconds=8.0, frozen=(), now_hours=0.0, hint=()):
    days = world.graph["meta"]["horizon_days"]
    duty = world.graph["meta"]["duty_hours"] * 60 // STEP_MIN
    horizon = DAY * days
    now = int(now_hours * 60 // STEP_MIN)
    cargo = [c["code"] for c in world.cargo]
    weight = weights(world)
    model = cp_model.CpModel()

    slots, parking, delivered, from_stock, objective = {}, {}, {}, {}, []

    # sorties already under way when re-planning: they stay exactly as they were
    for s in frozen:
        park_start, size = park_interval(s)
        parking.setdefault(s["dest"], []).append(
            model.new_fixed_size_interval_var(park_start, size, f"frozen_{s['id']}"))
        for c, tonnes in s["loads"].items():
            delivered.setdefault((s["dest"], c), []).append(tonnes)
            from_stock.setdefault((s["base"], c), []).append(tonnes)

    for ac in world.graph["aircraft"]:
        tail = ac["tail"]
        options = {d: world.missions[tail, d] for d in world.relief if world.missions[tail, d]["feasible"]}
        if tail in world.down or not options:
            continue
        earliest = max([now] + [int(round(s["end_h"] * 60 / STEP_MIN)) for s in frozen if s["tail"] == tail])
        count = min(16, days * max(1, duty // min(m["duration_steps"] for m in options.values())))
        previous, rows = None, []
        for k in range(count):
            name = f"{tail}_{k}"
            active = model.new_bool_var(f"on_{name}")
            late = model.new_bool_var(f"late_{name}")
            start = model.new_int_var(0, horizon, f"s_{name}")
            end = model.new_int_var(0, horizon, f"e_{name}")
            x = {d: model.new_bool_var(f"x_{name}_{d}") for d in options}
            model.add(sum(x.values()) == active)
            model.add(end == start + sum(options[d]["duration_steps"] * x[d] for d in options))
            model.add(start >= earliest).only_enforce_if(active)
            model.add(start == 0).only_enforce_if(active.negated())
            model.add_implication(late, active)
            # the whole sortie fits inside one crew duty window
            for day in range(days):
                flag = model.new_bool_var(f"day{day}_{name}")
                model.add(start >= day * DAY).only_enforce_if(flag)
                model.add(end <= day * DAY + duty).only_enforce_if(flag)
                if day == 0:
                    first_day = flag
                    all_days = [flag]
                else:
                    all_days.append(flag)
            model.add(sum(all_days) == active)
            day_flags = all_days
            model.add(late == active - first_day)
            if previous:
                model.add_implication(active, previous["active"])
                model.add(start >= previous["end"]).only_enforce_if(active)

            loads, lates = {}, {}
            for d, m in options.items():
                park = model.new_optional_fixed_size_interval_var(
                    start + m["unload_from_steps"], m["unload_steps"], x[d], f"park_{name}_{d}")
                parking.setdefault(d, []).append(park)
                for c in cargo:
                    cap = min(m["payload_t"], world.needs.get((d, c), 0))
                    y = model.new_int_var(0, cap, f"y_{name}_{d}_{c}")
                    z = model.new_int_var(0, cap, f"late_{name}_{d}_{c}")  # tonnes arriving after day 1
                    model.add(z <= y)
                    model.add(z <= cap * late)
                    model.add(z >= y - cap * (1 - late))
                    loads[d, c], lates[d, c] = y, z
                    delivered.setdefault((d, c), []).append(y)
                    from_stock.setdefault((ac["base"], c), []).append(y)
                    w = weight.get((d, c), 0)
                    objective += [10 * w * y, -int(round(10 * w * (1 - LATE_FACTOR))) * z]
                model.add(sum(loads[d, c] for c in cargo) <= m["payload_t"] * x[d])
                objective.append(-int(round(m["fuel_t"] * 20)) * x[d])
            objective.append(-1 * start)  # among equal plans, leave early
            previous = dict(active=active, end=end)
            rows.append(dict(active=active, start=start, end=end, late=late, days=day_flags, x=x,
                             loads=loads, lates=lates, options=options))
        slots[tail] = rows

    for key, items in delivered.items():
        model.add(sum(items) <= max(world.needs.get(key, 0), sum(i for i in items if isinstance(i, int))))
    for (base, c), items in from_stock.items():
        model.add(sum(items) <= max(world.stock.get((base, c), 0), sum(i for i in items if isinstance(i, int))))
    for dest, intervals in parking.items():
        model.add_cumulative(intervals, [1] * len(intervals), world.airfields[dest]["parking"])

    # warm start: a complete solution (every variable), so the solver starts from it and can only improve
    if hint:
        plan_by_tail = {}
        for s in sorted(hint, key=lambda s: s["start_h"]):
            if not s.get("frozen") and s["start_h"] >= now_hours - 1e-9 and s["tail"] in slots:
                plan_by_tail.setdefault(s["tail"], []).append(s)
        for tail, rows in slots.items():
            given = [s for s in plan_by_tail.get(tail, []) if s["dest"] in rows[0]["x"]][:len(rows)]
            for k, row in enumerate(rows):
                s = given[k] if k < len(given) else None
                on = s is not None
                st = int(round(s["start_h"] * 60 / STEP_MIN)) if on else 0
                dur = row["options"][s["dest"]]["duration_steps"] if on else 0
                day = st // DAY if on else -1
                model.add_hint(row["active"], int(on))
                model.add_hint(row["start"], st)
                model.add_hint(row["end"], st + dur)
                model.add_hint(row["late"], int(on and day > 0))
                for i, flag in enumerate(row["days"]):
                    model.add_hint(flag, int(i == day))
                for d, var in row["x"].items():
                    model.add_hint(var, int(on and d == s["dest"]))
                for (d, c), var in row["loads"].items():
                    t = min(s["loads"].get(c, 0), world.needs.get((d, c), 0)) if on and d == s["dest"] else 0
                    model.add_hint(var, t)
                    model.add_hint(row["lates"][d, c], t if on and day > 0 else 0)

    if not slots:
        sorties = [dict(s, frozen=True) for s in frozen]
        return dict(sorties=sorties, solver=dict(status="optimal", gap_pct=0.0, seconds=0.0))

    model.maximize(sum(objective))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = seconds
    solver.parameters.num_workers = 8
    solver.parameters.random_seed = 7
    solver.parameters.relative_gap_limit = 0.005
    solver.parameters.repair_hint = True
    status = solver.solve(model)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        raise RuntimeError(f"solver returned {solver.status_name(status)}")

    sorties = [dict(s, frozen=True) for s in frozen]
    for tail, rows in slots.items():
        for row in rows:
            if not solver.value(row["active"]):
                continue
            dest = next(d for d, v in row["x"].items() if solver.value(v))
            m = row["options"][dest]
            loads = {c: solver.value(row["loads"][dest, c]) for c in cargo}
            if not any(loads.values()):
                continue
            start_step = solver.value(row["start"])
            start = start_step * STEP_MIN / 60
            takeoff = start + m["load_min"] / 60
            arrive = takeoff + m["out_hours"]
            leave = arrive + m["offload_min"] / 60
            sorties.append(dict(
                tail=tail, type=m["type"], base=m["base"], dest=dest, frozen=False,
                start_h=round(start, 3), takeoff_h=round(takeoff, 3), arrive_h=round(arrive, 3),
                leave_h=round(leave, 3), end_h=round(start + m["duration_steps"] * STEP_MIN / 60, 3),
                park_start=start_step + m["unload_from_steps"], park_steps=m["unload_steps"],
                loads=loads, tonnes=sum(loads.values()), payload_t=m["payload_t"], refuel_at=m["refuel_at"],
                flight_hours=m["flight_hours"], distance_km=m["distance_km"], fuel_t=m["fuel_t"],
                max_risk=m["max_risk"], risky_km=m["risky_km"],
                out_path=m["out_path"], back_path=m["back_path"]))
    sorties.sort(key=lambda s: (s["start_h"], s["tail"]))
    for i, s in enumerate(sorties, 1):
        s["id"] = f"S{i:02d}"

    best, bound = solver.objective_value, solver.best_objective_bound
    gap = abs(bound - best) / max(abs(best), 1.0)
    return dict(sorties=sorties, solver=dict(
        status="optimal" if status == cp_model.OPTIMAL and gap < 1e-6 else "feasible",
        gap_pct=round(100 * gap, 1), seconds=round(solver.wall_time, 1)))


def metrics(world, sorties):
    weight = weights(world)
    got, early = {k: 0 for k in world.needs}, {k: 0 for k in world.needs}
    score = 0.0
    for s in sorties:
        late = s["start_h"] >= 24
        for c, tonnes in s["loads"].items():
            if (s["dest"], c) not in got:
                continue
            got[s["dest"], c] += tonnes
            early[s["dest"], c] += 0 if late else tonnes
            score += weight[s["dest"], c] / 10 * tonnes * (LATE_FACTOR if late else 1)
    need_total = sum(world.needs.values())
    total = sum(got.values())
    return dict(
        delivered_t=total, needed_t=need_total, coverage_pct=round(100 * total / need_total, 1) if need_total else 0.0,
        delivered_day1_t=sum(early.values()),
        medical_t=sum(v for (d, c), v in got.items() if c == "MED"),
        medical_needed_t=sum(v for (d, c), v in world.needs.items() if c == "MED"),
        score=round(score), sorties=len(sorties),
        flight_hours=round(sum(s["flight_hours"] for s in sorties), 1),
        fuel_t=round(sum(s["fuel_t"] for s in sorties), 1),
        risky_km=round(sum(s.get("risky_km", 0) for s in sorties)),
        risky_sorties=sum(1 for s in sorties if s.get("max_risk", 0) >= 0.4),
        max_risk=max([s.get("max_risk", 0) for s in sorties] or [0]),
        by_need=[dict(airfield=d, cargo=c, needed=world.needs[d, c], delivered=got[d, c], day1=early[d, c])
                 for d, c in sorted(world.needs)])
