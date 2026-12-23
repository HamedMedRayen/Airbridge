"""Every figure of the poster's results, recomputed with the current model.

    python scripts/results.py               # fixed exercise weather (reproducible) and today's live forecast
    python scripts/results.py --fixed-only
    python scripts/results.py --stability 5 --long 60   # spread over repeated 8 s runs, and a longer reference run

Writes data/results.json. Same settings as the dashboard: solver time limit SOLVER_SECONDS (8 s), every disruption
starting at Day 1, 06:00 with the flights already under way kept, and the "Speed first" safety level unless stated.
"""
import argparse, json, os, statistics, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
os.environ.setdefault("NEO4J_URI", "")
from app import config, routing, weather  # noqa: E402
from app.service import Service  # noqa: E402
from app.store import Store  # noqa: E402
from app.scenario import World  # noqa: E402

config.NEO4J_URI = ""
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
OUT = ROOT / "data" / "results.json"
START_H = 6.0  # Day 1, 06:00
SCENARIOS = [("Normal day", []), ("ATLAS-02 down", ["atlas02_down"]), ("Medical surge", ["crete_medical"]),
             ("Ionian storm", ["ionian_storm"]), ("Italy airspace", ["italy_airspace"]),
             ("Kalamata runway", ["runway_kalamata"]),
             ("All 5 problems", ["atlas02_down", "crete_medical", "ionian_storm", "italy_airspace", "runway_kalamata"])]


def graph_stats(svc):
    g = svc.graph
    relief = [a for a in g["airfields"] if a["role"] == "relief"]
    return dict(airfields=len(g["airfields"]), relief_airfields=len(relief), waypoints=len(g["waypoints"]),
                vertices=len(g["airfields"]) + len(g["waypoints"]), legs=len(g["legs"]), airspaces=len(g["airspaces"]),
                aircraft=len(g["aircraft"]), demand_t=sum(n["tonnes"] for n in g["needs"]),
                horizon_h=24 * g["meta"]["horizon_days"])


def scenarios(svc, risk="off"):
    rows, normal = [], None
    for name, events in SCENARIOS:
        t = time.time()
        plan = svc.plan(events, START_H if events else 0.0, risk)["plan"]
        rule = svc.rule_plan(events, START_H if events else 0.0, risk)
        a, b = plan["metrics"], rule["metrics"]
        row = dict(scenario=name, events=events,
                   cpsat_t=a["delivered_t"], greedy_t=b["delivered_t"], gain_t=a["delivered_t"] - b["delivered_t"],
                   gain_pct=round(100 * (a["delivered_t"] - b["delivered_t"]) / max(b["delivered_t"], 1), 1),
                   needed_t=a["needed_t"], coverage_pct=a["coverage_pct"],
                   medical_t=a["medical_t"], medical_needed_t=a["medical_needed_t"], greedy_medical_t=b["medical_t"],
                   score=a["score"], greedy_score=b["score"],
                   score_gain_pct=round(100 * (a["score"] - b["score"]) / max(b["score"], 1), 1),
                   gap_pct=plan["solver"]["gap_pct"], status=plan["solver"]["status"],
                   sorties=a["sorties"], greedy_sorties=b["sorties"], day1_t=a["delivered_day1_t"],
                   fuel_per_t=round(a["fuel_t"] / max(a["delivered_t"], 1), 3),
                   refuel_stops=sum(1 for s in plan["sorties"] if s.get("refuel_at")))
        normal = normal or row
        row["lost_vs_normal_t"] = row["cpsat_t"] - normal["cpsat_t"]
        rows.append(row)
        print(f"  {name}: CP-SAT {row['cpsat_t']} t, greedy {row['greedy_t']} t ({row['gain_pct']:+} %), "
              f"medical {row['medical_t']}/{row['medical_needed_t']}, gap {row['gap_pct']} %  [{time.time() - t:.0f} s]")
    singles = [r for r in rows if len(r["events"]) == 1]
    together = rows[-1]
    return rows, dict(sum_of_single_losses_t=-sum(r["lost_vs_normal_t"] for r in singles if r["scenario"] != "Medical surge"),
                      all_together_loss_t=-together["lost_vs_normal_t"])


def safety_levels(svc):
    rows = []
    for r in svc.risk_cost():
        r = dict(r, worst_label=next(lbl for lim, lbl in ((0.4, "calm"), (0.7, "moderate"), (1.01, "high")) if r["max_risk"] < lim))
        rows.append(r)
        print(f"  {r['label']}: {r['delivered_t']} t, medical {r['medical_t']} t, rough {r['risky_km']} km on "
              f"{r['risky_sorties']} flights, worst {r['max_risk']:.2f}")
    return rows


def routing_benchmark(svc, repeats=20):
    """Dijkstra against Bellman-Ford on every (fleet type and base, destination) for the 3 safety levels."""
    per_query, same, n = [], 0, 0
    for mode in weather.MODES:
        world = World(svc.graph, svc.network, (), mode)
        types = {t["code"]: t for t in svc.graph["aircraft_types"]}
        pairs = sorted({(a["type"], a["base"]) for a in svc.graph["aircraft"]})  # the fleet's (type, base) pairs
        for code, base in pairs:
            if True:
                adj = world.adjacency(types[code], base)
                for dest in world.relief:
                    d = routing.dijkstra(adj, base, dest)
                    if not d:
                        continue
                    b = routing.bellman_ford(adj, base, dest)
                    n += 1
                    same += abs(d["cost"] - b["cost"]) <= 1e-9 * max(1, d["cost"])
                    td, tb = [], []
                    for _ in range(repeats):
                        s = time.perf_counter(); routing.dijkstra(adj, base, dest); td.append(time.perf_counter() - s)
                        s = time.perf_counter(); routing.bellman_ford(adj, base, dest); tb.append(time.perf_counter() - s)
                    per_query.append((statistics.median(td) * 1000, statistics.median(tb) * 1000))
    dj, bf = statistics.median(q[0] for q in per_query), statistics.median(q[1] for q in per_query)
    speedups = [b / d for d, b in per_query if d > 0]
    out = dict(queries=n, repeats=repeats, identical_cost=same, dijkstra_median_ms=round(dj, 3),
               bellman_ford_median_ms=round(bf, 3), speedup_median=round(statistics.median(speedups), 1),
               speedup_min=round(min(speedups), 1), speedup_max=round(max(speedups), 1))
    print(f"  {n} queries: Dijkstra {dj:.3f} ms, Bellman-Ford {bf:.3f} ms, {out['speedup_median']}x faster (median), "
          f"same cost on {same}/{n}")
    return out


def stability(repeats, long_seconds):
    """The solver stops at its time limit with 8 threads, so two runs can differ. Repeat every scenario (fixed
    weather), each time from a fresh normal-day plan, then once with a longer limit as a reference."""
    config.LIVE_WIND = False
    runs = []
    for k in range(repeats):
        print(f"Repeat {k + 1}/{repeats} ({config.SOLVER_SECONDS:g} s)…")
        runs.append(scenarios(Service(Store(":memory:")))[0])
    short = config.SOLVER_SECONDS
    config.SOLVER_SECONDS = long_seconds
    print(f"Reference run ({long_seconds:g} s)…")
    ref = scenarios(Service(Store(":memory:")))[0]
    config.SOLVER_SECONDS = short
    spread = lambda xs: dict(median=statistics.median(xs), min=min(xs), max=max(xs))
    rows = []
    for i, (name, _) in enumerate(SCENARIOS):
        rs = [r[i] for r in runs]
        rows.append(dict(scenario=name, cpsat_t=spread([r["cpsat_t"] for r in rs]), greedy_t=spread([r["greedy_t"] for r in rs]),
                         gain_t=spread([r["gain_t"] for r in rs]), medical_t=spread([r["medical_t"] for r in rs]),
                         medical_needed_t=rs[0]["medical_needed_t"], score_gain_pct=spread([r["score_gain_pct"] for r in rs]),
                         gap_pct=spread([r["gap_pct"] for r in rs]),
                         runs_better_score=sum(r["score"] >= r["greedy_score"] for r in rs),
                         runs_more_tonnes=sum(r["cpsat_t"] >= r["greedy_t"] for r in rs),
                         reference=dict(seconds=long_seconds, cpsat_t=ref[i]["cpsat_t"], greedy_t=ref[i]["greedy_t"],
                                        medical_t=ref[i]["medical_t"], gap_pct=ref[i]["gap_pct"],
                                        score_gain_pct=ref[i]["score_gain_pct"])))
    return dict(repeats=repeats, seconds=short, rows=rows)


def run(live):
    config.LIVE_WIND = live
    svc = Service(Store(":memory:"))
    label = "live forecast" if svc.weather.live else "fixed exercise weather"
    print(f"\n=== {label} ({svc.weather.source}) ===")
    res = dict(weather=label, weather_source=svc.weather.source, live=svc.weather.live, graph=graph_stats(svc))
    print("Scenarios (Speed first, problems from Day 1 06:00)…")
    res["scenarios"], res["disruption_costs"] = scenarios(svc)
    print("Safety levels (normal day)…")
    res["safety_levels"] = safety_levels(svc)
    res["fields_closed"] = {m: [a["id"] for a in svc.graph["airfields"]
                                if svc.weather.field(a["id"])["risk"] > weather.MODES[m]["field_limit"]]
                            for m in ("balanced", "cautious")}
    if not live:
        print("Routing benchmark…")
        res["routing"] = routing_benchmark(svc)
    return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fixed-only", action="store_true")
    ap.add_argument("--stability", type=int, default=0, help="repeat every scenario this many times (fixed weather)")
    ap.add_argument("--long", type=float, default=60, help="time limit of the reference run, seconds")
    args = ap.parse_args()
    if args.stability:
        out = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
        out["stability"] = stability(args.stability, args.long)
        OUT.write_text(json.dumps(out, indent=1), encoding="utf-8")
        print(f"Wrote {OUT.relative_to(ROOT)}")
        return
    out = dict(generated=time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime()), solver_seconds=config.SOLVER_SECONDS,
               start_hour=START_H, fixed=run(False))
    if not args.fixed_only:
        out["live"] = run(True)
    OUT.write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(f"\nWrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
