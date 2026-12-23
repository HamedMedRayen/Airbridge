"""Validation of the model against real observations, plus checks of the model itself.

    python scripts/validate.py                 # last 365 days up to yesterday
    python scripts/validate.py --start 2025-01-01 --end 2025-12-31

Writes data/validation.json, shown in the dashboard (Validation page). Downloads are cached in
data/validation_cache/ (git-ignored), so a second run is fast.

1. Weather backtest. The engine scores each airfield from the Open-Meteo forecast and closes it when the score is
   above the safety level's limit. Here the same formula is applied, hour by hour, to
     - the forecasts Open-Meteo actually issued for those hours (Historical Forecast API), and
     - the METAR reports observed at the same airfields (Iowa Environmental Mesonet archive).
   Observed "bad" hour: the METAR visibility and gusts, put through the same formula, exceed the limit
   (Balanced 0.75 = visibility under 1,850 m or gusts over 74 km/h), or a thunderstorm (TS) is reported.
   The scores per hour then say how often the forecast is right, and the scores per day test the engine's rule
   (worst hour of the next 24 h closes the airfield for the whole plan).
2. Thunderstorms. Forecast storm score >= 0.4 (CAPE >= 900 J/kg) on a day, against a TS report that day.
3. Routing. Dijkstra and Bellman-Ford on every (aircraft type, base, destination); route time against the
   straight great-circle time at cruise speed.
4. Solver. The normal-day plan at the dashboard's time limit against a 10x longer run.
5. Sensitivity. Normal-day plan when each assumed input moves by a plausible amount.

Checks of the check itself:
6. Decoder cross-check. Every raw METAR is decoded again here, independently of the archive's own numbers
   (visibility group or CAVOK, wind and gust group, TS codes), and the two are compared report by report,
   then hour by hour on the bad / not bad verdict. A unit or parsing mistake would show up here.
7. Hand check. A few sample days (a confirmed closure, a false alarm, a missed bad day) are kept hour by hour,
   with the raw METAR text next to the computed scores, so anyone can verify them by eye.
8. Lead time. The archive keeps the latest forecast for each hour, a few hours ahead. Here the same test is
   repeated with the ICON-EU runs issued 1 and 2 days before (Open-Meteo Single Runs API), over the days those
   runs are kept, to see how much the forecast degrades with the lead time a 48 h plan really has.
"""
import argparse, csv, io, json, math, os, re, statistics, sys, time
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
os.environ.setdefault("NEO4J_URI", "")
os.environ["LIVE_WIND"] = "0"  # model checks use the fixed exercise weather, so they are reproducible
import httpx
from app import config, dispatcher, planner, routing, weather
from app.scenario import World

config.NEO4J_URI = ""
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # Windows consoles
CACHE = ROOT / "data" / "validation_cache"
OUT = ROOT / "data" / "validation.json"
MI_TO_M, KT_TO_KMH = 1609.344, 1.852
METAR_SOURCE = "Iowa Environmental Mesonet, ASOS/METAR archive (mesonet.agron.iastate.edu)"
FORECAST_SOURCE = "Open-Meteo Historical Forecast API (historical-forecast-api.open-meteo.com)"
RUNS_SOURCE = "Open-Meteo Single Runs API, ICON-EU 00 UTC runs (single-runs-api.open-meteo.com)"
RUNS_MODEL = "icon_eu"  # the model behind the archive's values over this region (checked: identical at Kalamata)


def get(url, params, name, refresh):
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / name
    if path.exists() and not refresh:
        return path.read_text(encoding="utf-8")
    for attempt in range(4):
        try:
            res = httpx.get(url, params=params, timeout=180)
            res.raise_for_status()
            path.write_text(res.text, encoding="utf-8")
            return res.text
        except httpx.HTTPError as exc:
            print(f"  download failed ({exc}), retrying…")
            time.sleep(5 * (attempt + 1))
    raise SystemExit(f"could not download {name}")


# ---------------------------------------------------------------- independent METAR decoder
WIND_RE = re.compile(r"(?<!\S)(?:\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)(?!\S)")
VIS_RE = re.compile(r"(?<!\S)(\d{4})(?:NDV|[NSEW]{1,2})?(?!\S)")
TS_RE = re.compile(r"(?<!\S)(?!RE)(?:[+-]|VC)?(?:[A-Z]{2})?TS(?:[A-Z]{2})*(?!\S)")
TREND = re.compile(r"(?<!\S)(?:TEMPO|BECMG|NOSIG|RMK)(?!\S)")


def decode_metar(text):
    """(visibility m, wind or gust kt, thunderstorm) read straight from the raw METAR, trend and remarks cut off.
    Visibility: the prevailing 4-digit group, 9999 and CAVOK as 10 km. Wind: the gust if reported, else the mean."""
    body = TREND.split(text, maxsplit=1)[0]
    vis = 10000.0 if re.search(r"(?<!\S)CAVOK(?!\S)", body) else None
    w = WIND_RE.search(body)
    if vis is None:
        m = VIS_RE.search(body, w.end() if w else 0)
        if m:
            vis = 10000.0 if m.group(1) == "9999" else float(m.group(1))
    wind = None
    if w:
        wind = float(w.group(2) or w.group(1)) * (1.94384 if w.group(3) == "MPS" else 1.0)
    return vis, wind, bool(TS_RE.search(body))


# ---------------------------------------------------------------- observations
def metars(fields, start, end, refresh):
    """station -> hour (YYYY-MM-DDTHH) -> dict(vis_m, gust_kmh, ts, raw, and the same three from our own decoder),
    plus the report-by-report comparison of the archive's numbers with our decoder."""
    stop = end + timedelta(days=1)  # the archive's end date is exclusive
    params = [("station", f["icao"]) for f in fields] + [
        ("data", "metar"), ("data", "vsby"), ("data", "gust"), ("data", "sknt"), ("data", "wxcodes"),
        ("year1", start.year), ("month1", start.month), ("day1", start.day),
        ("year2", stop.year), ("month2", stop.month), ("day2", stop.day),
        ("tz", "Etc/UTC"), ("format", "onlycomma"), ("latlon", "no"), ("missing", "M"),
        ("trace", "T"), ("direct", "no"), ("report_type", "3"), ("report_type", "4")]
    text = get("https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py", params, f"metar_raw_{start}_{end}.csv", refresh)
    out = defaultdict(dict)
    chk = dict(reports=0, vis_both=0, vis_same=0, wind_both=0, wind_same=0, ts_same=0, examples=[])
    for r in csv.DictReader(io.StringIO(text)):
        hour = r["valid"][:13].replace(" ", "T")
        if hour[:10] > str(end):
            continue
        num = lambda k: float(r[k]) if r[k] not in ("M", "T", "") else None
        vis = num("vsby")
        gust = num("gust") if num("gust") is not None else num("sknt")
        ts = "TS" in (r["wxcodes"] or "")
        raw = (r.get("metar") or "").strip()
        dvis, dwind, dts = decode_metar(raw)
        # the archive against our decoder (visibility compared up to 10 km: METARs do not report more)
        chk["reports"] += 1
        same = True
        if vis is not None and dvis is not None:
            chk["vis_both"] += 1
            a, b = min(vis * MI_TO_M, 10000), dvis
            ok = (a >= 9000 and b >= 9000) or abs(a - b) <= max(60, 0.03 * b)
            chk["vis_same"] += ok; same &= ok
        if gust is not None and dwind is not None:
            chk["wind_both"] += 1
            ok = abs(gust - dwind) <= 1
            chk["wind_same"] += ok; same &= ok
        chk["ts_same"] += ts == dts; same &= ts == dts
        if not same and len(chk["examples"]) < 6:
            chk["examples"].append(dict(raw=raw, archive=dict(vis_m=round(vis * MI_TO_M) if vis is not None else None,
                                                          wind_kt=gust, ts=ts),
                                        decoded=dict(vis_m=dvis, wind_kt=dwind, ts=dts)))
        h = out[r["station"]].setdefault(hour, dict(vis_m=None, gust_kmh=None, ts=False, raw=[],
                                                    d_vis_m=None, d_gust_kmh=None, d_ts=False))
        if vis is not None:
            h["vis_m"] = min(h["vis_m"] or 1e9, vis * MI_TO_M)
        if gust is not None:
            h["gust_kmh"] = max(h["gust_kmh"] or 0, gust * KT_TO_KMH)
        h["ts"] = h["ts"] or ts
        if dvis is not None:
            h["d_vis_m"] = min(h["d_vis_m"] or 1e9, dvis)
        if dwind is not None:
            h["d_gust_kmh"] = max(h["d_gust_kmh"] or 0, dwind * KT_TO_KMH)
        h["d_ts"] = h["d_ts"] or dts
        if raw:
            h["raw"].append(raw)
    return out, chk


def forecasts(fields, start, end, refresh):
    """station -> hour -> dict(vis_m, gust_kmh, cape, w300)"""
    text = get("https://historical-forecast-api.open-meteo.com/v1/forecast", {
        "latitude": ",".join(f"{f['lat']:.4f}" for f in fields),
        "longitude": ",".join(f"{f['lon']:.4f}" for f in fields),
        "start_date": str(start), "end_date": str(end),
        "hourly": "visibility,wind_gusts_10m,cape,wind_speed_300hPa"}, f"forecast_{start}_{end}.json", refresh)
    return parse_forecast(fields, json.loads(text))


def parse_forecast(fields, data):
    data = data if isinstance(data, list) else [data]
    out = {}
    for f, d in zip(fields, data):
        h = d["hourly"]
        out[f["icao"]] = {t[:13]: dict(vis_m=v, gust_kmh=g, cape=c or 0.0, w300=w or 0.0)
                          for t, v, g, c, w in zip(h["time"], h["visibility"], h["wind_gusts_10m"], h["cape"], h["wind_speed_300hPa"])
                          if v is not None and g is not None}
    return out


def forecast_run(fields, run, refresh):
    """The ICON-EU run issued at 00 UTC on `run` (72 h), or None when Open-Meteo does not keep it."""
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / f"run_{RUNS_MODEL}_{run}.json"
    if path.exists() and not refresh:
        data = json.loads(path.read_text(encoding="utf-8"))
    else:
        params = {"latitude": ",".join(f"{f['lat']:.4f}" for f in fields),
                  "longitude": ",".join(f"{f['lon']:.4f}" for f in fields),
                  "run": f"{run}T00:00", "forecast_days": 3, "models": RUNS_MODEL,
                  "hourly": "visibility,wind_gusts_10m,cape,wind_speed_300hPa"}
        data = None
        for attempt in range(4):
            try:
                res = httpx.get("https://single-runs-api.open-meteo.com/v1/forecast", params=params, timeout=120)
                if res.status_code == 400 and "not available" in res.text:
                    data = {"missing": True}
                    break
                if res.status_code == 429:
                    time.sleep(30 * (attempt + 1)); continue
                res.raise_for_status()
                data = res.json()
                break
            except httpx.HTTPError as exc:
                print(f"  run {run}: download failed ({exc}), retrying…")
                time.sleep(5 * (attempt + 1))
        if data is None:
            return None  # not cached: a later run tries again
        path.write_text(json.dumps(data), encoding="utf-8")
        time.sleep(0.4)  # stay well inside the free API's rate limit
    return None if isinstance(data, dict) and data.get("missing") else parse_forecast(fields, data)


def ratio(a, b):
    return round(a / b, 3) if b else None


def scores(hits, misses, false_alarms):
    """Probability of detection, false alarm ratio, frequency bias (forecast events / observed events)."""
    return dict(hits=hits, misses=misses, false_alarms=false_alarms,
                pod=ratio(hits, hits + misses), far=ratio(false_alarms, hits + false_alarms),
                bias=ratio(hits + false_alarms, hits + misses))


def score_fc_surface(x):  # gusts and fog only: what a METAR can confirm
    return weather.field_risk(0.0, x["gust_kmh"], x["vis_m"])[0]


def score_fc_full(x):  # the score the engine uses: en-route weather at the field included
    return weather.field_risk(weather.point_risk(x["cape"], x["w300"])[0], x["gust_kmh"], x["vis_m"])[0]


def score_ob(x, decoded=False):
    vis, gust = (x["d_vis_m"], x["d_gust_kmh"]) if decoded else (x["vis_m"], x["gust_kmh"])
    return weather.field_risk(0.0, gust or 0.0, vis if vis is not None else 10000)[0]


def ob_bad(x, limit, decoded=False):
    return score_ob(x, decoded) > limit or (x["d_ts"] if decoded else x["ts"])


def sample_day(f, d, hs, o, p, limit, kind, why):
    """One day hour by hour, raw METARs next to the computed scores: the hand check."""
    rows = []
    for h in hs:
        x, y = o[h], p[h]
        rows.append(dict(
            hour=h[11:13], raw=x["raw"],
            vis_m=round(x["vis_m"]) if x["vis_m"] is not None else None,
            gust_kmh=round(x["gust_kmh"]) if x["gust_kmh"] is not None else None, ts=x["ts"],
            ob=round(score_ob(x), 2), ob_bad=ob_bad(x, limit),
            fc_vis_m=round(y["vis_m"]), fc_gust_kmh=round(y["gust_kmh"]), fc_cape=round(y["cape"]),
            fc=round(score_fc_full(y), 2), fc_bad=score_fc_full(y) > limit))
    return dict(airfield=f["id"], day=d, kind=kind, why=why, limit=limit, closed=max(r["fc"] for r in rows) > limit,
                bad_hours=sum(r["ob_bad"] for r in rows), hours=rows)


def weather_backtest(graph, start, end, refresh):
    fields = graph["airfields"]
    print(f"Weather backtest {start} → {end}: downloading METARs and archived forecasts for {len(fields)} airfields…")
    (obs, decoder), fc = metars(fields, start, end, refresh), forecasts(fields, start, end, refresh)
    modes = {m: weather.MODES[m]["field_limit"] for m in ("balanced", "cautious")}
    rows, total = [], {m: defaultdict(int) for m in modes}
    all_days = [str(start + timedelta(days=i)) for i in range((end - start).days + 1)]
    storm_total = defaultdict(int)
    verdict = dict(hours=0, same=0)  # hour by hour: bad / not bad from the archive's numbers vs our own decoder
    candidates = []  # (kind, sort key, airfield, day, hours) for the hand check
    for f in fields:
        o, p = obs.get(f["icao"], {}), fc.get(f["icao"], {})
        hours = sorted(set(o) & set(p))
        row = dict(airfield=f["id"], name=f["name"], role=f["role"], metar_hours=len(hours))
        if len(hours) < 24 * 30:
            row["note"] = "too few METAR reports for a backtest" if hours else "no METAR reports in the archive"
            rows.append(row)
            continue

        def fc_surface(h):  # gusts and fog only: what a METAR can confirm
            x = p[h]
            return weather.field_risk(0.0, x["gust_kmh"], x["vis_m"])[0]

        def fc_full(h):  # the score the engine uses: en-route weather at the field included
            x = p[h]
            return weather.field_risk(weather.point_risk(x["cape"], x["w300"])[0], x["gust_kmh"], x["vis_m"])[0]

        def ob_surface(h):
            x = o[h]
            return weather.field_risk(0.0, x["gust_kmh"] or 0.0, x["vis_m"] if x["vis_m"] is not None else 10000)[0]

        days = defaultdict(list)
        for h in hours:
            days[h[:10]].append(h)
        # the real data day by day, for the dashboard's charts (Balanced limit; None when there is no report that day)
        limit = modes["balanced"]
        daily = dict(fc=[], ob=[], bad=[], ts=[], vis=[], gust=[])
        for d in all_days:
            hs = days.get(d)
            if not hs:
                for k in daily:
                    daily[k].append(None)
                continue
            vis = [o[h]["vis_m"] for h in hs if o[h]["vis_m"] is not None]
            gust = [o[h]["gust_kmh"] for h in hs if o[h]["gust_kmh"] is not None]
            daily["fc"].append(round(max(fc_full(h) for h in hs), 2))
            daily["ob"].append(round(max(ob_surface(h) for h in hs), 2))
            daily["bad"].append(sum(1 for h in hs if ob_surface(h) > limit or o[h]["ts"]))
            daily["ts"].append(int(any(o[h]["ts"] for h in hs)))
            daily["vis"].append(round(min(vis), -2) if vis else None)
            daily["gust"].append(round(max(gust)) if gust else None)
        row["daily"] = daily
        for h in hours:
            verdict["hours"] += 1
            verdict["same"] += ob_bad(o[h], limit) == ob_bad(o[h], limit, decoded=True)
        for d, hs in days.items():
            if len(hs) < 18:
                continue  # hand-check days need a near-complete record
            fmax, nbad = max(fc_full(h) for h in hs), sum(1 for h in hs if ob_bad(o[h], limit))
            if fmax > limit and nbad >= 3:
                candidates.append(("confirmed", nbad, f, d, hs))
            elif fmax > limit and nbad == 0:
                candidates.append(("false_alarm", fmax, f, d, hs))
            elif fmax <= limit and nbad >= 2:
                candidates.append(("missed", nbad, f, d, hs))
        for mode, limit in modes.items():
            hit = miss = fa = 0
            for h in hours:
                fbad, obad = fc_surface(h) > limit, ob_surface(h) > limit
                hit += fbad and obad; miss += obad and not fbad; fa += fbad and not obad
            # the engine's rule: the worst forecast hour of the day closes the airfield for the whole day
            closed = [d for d, hs in days.items() if max(fc_full(h) for h in hs) > limit]
            bad_hours = {d: sum(1 for h in hs if ob_surface(h) > limit or o[h]["ts"]) for d, hs in days.items()}
            confirmed = [d for d in closed if bad_hours[d] > 0]
            observed_days = [d for d, n in bad_hours.items() if n > 0]
            row[mode] = dict(
                hourly=scores(hit, miss, fa),
                days=len(days), days_closed=len(closed), days_closed_confirmed=len(confirmed),
                days_observed_bad=len(observed_days),
                days_observed_bad_and_open=len([d for d in observed_days if d not in closed]),
                median_bad_hours_on_closed_days=statistics.median([bad_hours[d] for d in closed]) if closed else None,
                hours_lost=24 * len(closed), hours_really_bad=sum(bad_hours[d] for d in closed))
            t = total[mode]
            for k, v in (("hit", hit), ("miss", miss), ("fa", fa), ("days", len(days)), ("closed", len(closed)),
                         ("confirmed", len(confirmed)), ("obs_days", len(observed_days)),
                         ("missed_days", row[mode]["days_observed_bad_and_open"]),
                         ("hours_lost", 24 * len(closed)), ("hours_bad", row[mode]["hours_really_bad"])):
                t[k] += v
        # thunderstorms: forecast storm score >= 0.4 that day against a TS in the METARs
        sh = sm = sf = 0
        for d, hs in days.items():
            fstorm = max(weather.point_risk(p[h]["cape"], 0)[0] for h in hs) >= 0.4
            ots = any(o[h]["ts"] for h in hs)
            sh += fstorm and ots; sm += ots and not fstorm; sf += fstorm and not ots
        row["storms"] = scores(sh, sm, sf)
        for k, v in (("hit", sh), ("miss", sm), ("fa", sf)):
            storm_total[k] += v
        rows.append(row)
        print(f"  {f['id']}: {len(hours)} h compared, Balanced closes {row['balanced']['days_closed']} days, "
              f"{row['balanced']['days_closed_confirmed']} with a real bad hour")

    summary = {}
    for mode, t in total.items():
        summary[mode] = dict(
            limit=modes[mode],
            vis_threshold_m=round(5000 - modes[mode] * 4200), gust_threshold_kmh=round(40 + modes[mode] * 45),
            hourly=scores(t["hit"], t["miss"], t["fa"]),
            airfield_days=t["days"], days_closed=t["closed"], days_closed_confirmed=t["confirmed"],
            share_closed_confirmed=ratio(t["confirmed"], t["closed"]),
            days_observed_bad=t["obs_days"], days_observed_bad_and_open=t["missed_days"],
            share_of_closed_hours_really_bad=ratio(t["hours_bad"], t["hours_lost"]))
    summary["storms"] = scores(storm_total["hit"], storm_total["miss"], storm_total["fa"])

    # the hand check: the clearest day of each kind, each at a different airfield where possible
    limit, used, samples = modes["balanced"], set(), []
    why = dict(confirmed="The forecast closed the airfield and the reports show real bad weather.",
               false_alarm="The forecast closed the airfield, but every report that day was flyable.",
               missed="The forecast kept the airfield open, but the reports show bad hours.")
    for kind in ("confirmed", "false_alarm", "missed"):
        pool = sorted((c for c in candidates if c[0] == kind), key=lambda c: (-c[1], c[3]))
        pick = next((c for c in pool if c[2]["id"] not in used), pool[0] if pool else None)
        if pick:
            used.add(pick[2]["id"])
            samples.append(sample_day(pick[2], pick[3], pick[4], obs[pick[2]["icao"]], fc[pick[2]["icao"]], limit, kind, why[kind]))
    decoder.update(hours=verdict["hours"], hours_same_verdict=verdict["same"])
    return dict(start=str(start), end=str(end), days=all_days, sources=[METAR_SOURCE, FORECAST_SOURCE], summary=summary,
                airfields=rows, decoder=decoder, samples=samples), obs, fc


def lead_time(graph, obs, fc, start, end, refresh):
    """The same Balanced test with forecasts issued 0, 1 and 2 days ahead (ICON-EU 00 UTC runs), and the archive,
    all on the same airfield-days, so the only difference is how early the forecast was made."""
    fields = graph["airfields"]
    limit = weather.MODES["balanced"]["field_limit"]
    runs = {}
    day = start - timedelta(days=2)
    print(f"Lead-time test: downloading the {RUNS_MODEL} runs ({(end - day).days + 1} days, cached)…")
    while day <= end:
        runs[str(day)] = forecast_run(fields, day, refresh)
        day += timedelta(days=1)
    leads = {"archive": None, "0": 0, "1": 1, "2": 2}
    tally = {k: dict(hit=0, miss=0, fa=0, days=0, closed=0, confirmed=0, bad_days=0, missed_days=0) for k in leads}
    for f in fields:
        o = obs.get(f["icao"], {})
        if len(o) < 24 * 30:
            continue
        d = start
        while d <= end:
            ds = str(d)
            src = {"archive": fc.get(f["icao"], {})}
            for k, n in leads.items():
                if n is not None:
                    run = runs.get(str(d - timedelta(days=n)))
                    src[k] = run.get(f["icao"], {}) if run else {}
            hs = [f"{ds}T{h:02d}" for h in range(24)]
            hs = [h for h in hs if h in o and all(h in src[k] for k in leads)]
            d += timedelta(days=1)
            if len(hs) < 18:
                continue
            nbad = sum(1 for h in hs if ob_bad(o[h], limit))
            for k in leads:
                t, p = tally[k], src[k]
                for h in hs:
                    fb, obd = score_fc_surface(p[h]) > limit, score_ob(o[h]) > limit
                    t["hit"] += fb and obd; t["miss"] += obd and not fb; t["fa"] += fb and not obd
                closed = max(score_fc_full(p[h]) for h in hs) > limit
                t["days"] += 1; t["closed"] += closed; t["confirmed"] += closed and nbad > 0
                t["bad_days"] += nbad > 0; t["missed_days"] += nbad > 0 and not closed
    kept = [k for k, v in runs.items() if v]
    rows = []
    for k, t in tally.items():
        rows.append(dict(lead=k, hourly=scores(t["hit"], t["miss"], t["fa"]), airfield_days=t["days"],
                         days_closed=t["closed"], days_closed_confirmed=t["confirmed"],
                         share_closed_confirmed=ratio(t["confirmed"], t["closed"]),
                         days_observed_bad=t["bad_days"], days_observed_bad_and_open=t["missed_days"]))
        print(f"  {k}: {t['days']} airfield-days, closed {t['closed']}, confirmed {t['confirmed']}, missed {t['missed_days']}")
    return dict(model=RUNS_MODEL, source=RUNS_SOURCE, runs_kept=len(kept), first_run=min(kept) if kept else None,
                last_run=max(kept) if kept else None, limit=limit, rows=rows)


# ---------------------------------------------------------------- model checks
def network(graph):
    return routing.Network(graph, weather.assumed(graph["airfields"]))


def routing_check(graph):
    net = network(graph)
    world = World(graph, net, (), "off")
    same = total = 0
    worst_gap, detours = 0.0, []
    bases = sorted({a["base"] for a in graph["aircraft"]})
    for t in graph["aircraft_types"]:
        for base in bases:
            adj = world.adjacency(t, base)
            for dest in world.relief:
                d, b = routing.dijkstra(adj, base, dest), routing.bellman_ford(adj, base, dest)
                if not d:
                    continue
                total += 1
                gap = abs(d["cost"] - b["cost"]) / d["cost"]
                worst_gap = max(worst_gap, gap)
                same += gap < 1e-9
                a, z = net.points[base], net.points[dest]
                straight = weather.km((a["lat"], a["lon"]), (z["lat"], z["lon"]))
                detours.append(d["km"] / straight)
    return dict(pairs=total, dijkstra_equals_bellman_ford=same, worst_relative_gap=worst_gap,
                distance_vs_great_circle=dict(min=round(min(detours), 3), median=round(statistics.median(detours), 3),
                                              max=round(max(detours), 3)))


def solve(graph, seconds):
    world = World(graph, network(graph), (), "off")
    result = planner.solve(world, seconds=seconds, hint=dispatcher.solve(world)["sorties"])
    return result, planner.metrics(world, result["sorties"])


def solver_check(graph, seconds):
    short, ms = solve(graph, seconds)
    long, ml = solve(graph, seconds * 10)
    return dict(seconds=seconds, long_seconds=seconds * 10,
                score=ms["score"], score_long=ml["score"], delivered_t=ms["delivered_t"], delivered_t_long=ml["delivered_t"],
                gap_pct=short["solver"]["gap_pct"], gap_pct_long=long["solver"]["gap_pct"],
                score_shortfall_pct=round(100 * (ml["score"] - ms["score"]) / max(ml["score"], 1), 2))


def scaled(graph, what, factor):
    g = json.loads(json.dumps(graph))
    if what == "ground":
        for t in g["aircraft_types"]:
            t["load_min"], t["offload_min"] = round(t["load_min"] * factor), round(t["offload_min"] * factor)
    elif what == "cruise":
        for t in g["aircraft_types"]:
            t["cruise_kmh"] = round(t["cruise_kmh"] * factor)
    elif what == "parking":
        for a in g["airfields"]:
            a["parking"] = max(1, a["parking"] + int(factor))
    elif what == "stock":
        for s in g["stock"]:
            s["tonnes"] = round(s["tonnes"] * factor)
    elif what == "payload":
        for t in g["aircraft_types"]:
            t["max_payload_t"] = round(t["max_payload_t"] * factor)
            t["pr_payload_t"] = [round(p * factor, 1) for p in t["pr_payload_t"]]
    return g


SENSITIVITY = [  # (input, change, label)
    ("ground", 0.8, "Loading and unloading times −20 %"), ("ground", 1.2, "Loading and unloading times +20 %"),
    ("cruise", 0.9, "Cruise speed −10 %"), ("cruise", 1.1, "Cruise speed +10 %"),
    ("payload", 0.9, "Payload −10 %"), ("payload", 1.1, "Payload +10 %"),
    ("parking", -1, "One parking spot fewer per airfield"), ("parking", 1, "One parking spot more per airfield"),
    ("stock", 0.8, "Depot stocks −20 %"), ("stock", 1.2, "Depot stocks +20 %"),
]


def sensitivity(graph, seconds):
    _, base = solve(graph, seconds)
    rows = []
    for what, factor, label in SENSITIVITY:
        _, m = solve(scaled(graph, what, factor), seconds)
        rows.append(dict(input=what, label=label, delivered_t=m["delivered_t"], score=m["score"],
                         delivered_change_pct=round(100 * (m["delivered_t"] - base["delivered_t"]) / base["delivered_t"], 1),
                         score_change_pct=round(100 * (m["score"] - base["score"]) / base["score"], 1)))
        print(f"  {label}: {m['delivered_t']} t ({rows[-1]['delivered_change_pct']:+} %)")
    return dict(seconds=seconds, base=dict(delivered_t=base["delivered_t"], score=base["score"]), rows=rows)


def main():
    ap = argparse.ArgumentParser()
    yesterday = date.today() - timedelta(days=1)
    ap.add_argument("--start", type=date.fromisoformat, default=yesterday - timedelta(days=364))
    ap.add_argument("--end", type=date.fromisoformat, default=yesterday)
    ap.add_argument("--seconds", type=float, default=config.SOLVER_SECONDS)
    ap.add_argument("--refresh", action="store_true", help="download again instead of using the cache")
    ap.add_argument("--skip-model", action="store_true", help="weather backtest only")
    args = ap.parse_args()
    graph = json.loads(config.GRAPH_JSON.read_text(encoding="utf-8"))

    backtest, obs, fc = weather_backtest(graph, args.start, args.end, args.refresh)
    out = dict(generated=time.strftime("%Y-%m-%d"), weather=backtest)
    out["lead_time"] = lead_time(graph, obs, fc, args.start, args.end, args.refresh)
    if not args.skip_model:
        print("Routing check…")
        out["routing"] = routing_check(graph)
        print(f"Solver check ({args.seconds:g} s against {args.seconds * 10:g} s)…")
        out["solver"] = solver_check(graph, args.seconds)
        print("Sensitivity…")
        out["sensitivity"] = sensitivity(graph, args.seconds)
    elif OUT.exists():  # keep the previous model checks
        old = json.loads(OUT.read_text(encoding="utf-8"))
        out.update({k: old[k] for k in ("routing", "solver", "sensitivity") if k in old})
    OUT.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
