"""Known answers for the validation's own code (scripts/validate.py), so a parsing or unit mistake fails here.
Run: pytest tests"""
import json, os, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
os.environ["NEO4J_URI"] = ""
os.environ["LIVE_WIND"] = "0"
sys.path.insert(0, str(ROOT / "scripts"))
import validate as v  # noqa: E402


def test_decoder_reads_visibility_wind_and_storms():
    cases = {
        "LGKL 100050Z 34004KT CAVOK 20/19 Q1010": (10000, 4, False),
        "LGIR 101250Z 34025G38KT 9999 FEW020 25/10 Q1012 NOSIG": (10000, 38, False),
        "LGKL 120550Z VRB02KT 0300 R09/0450N FG VV001 12/12 Q1020 BECMG 3000": (300, 2, False),  # trend cut off
        "LICZ 051150Z 24015KT 4000 1500SW +TSRA BKN015CB 18/15 Q1005": (4000, 15, True),  # prevailing visibility
        "LMML 060450Z 31008KT 9999 VCTS SCT030 19/12 Q1008": (10000, 8, True),  # storm in the vicinity counts
        "LGAV 010000Z 36010KT 8000 -RA RETS BKN020 Q1015 TEMPO 2000 TSRA": (8000, 10, False),  # recent / forecast only
        "COR LGKL 100350Z 00000KT CAVOK 19/18 Q1011": (10000, 0, False),
    }
    for text, (vis, wind, ts) in cases.items():
        dvis, dwind, dts = v.decode_metar(text)
        assert (dvis, round(dwind), dts) == (vis, wind, ts), text
    vis, wind, _ = v.decode_metar("LMML 060450Z 31010MPS 9999 Q1008")
    assert round(wind, 1) == 19.4  # metres per second converted to knots


def test_bad_hour_thresholds_follow_the_engine_formula():
    limit = v.weather.MODES["balanced"]["field_limit"]
    hour = lambda vis, gust, ts=False: dict(vis_m=vis, gust_kmh=gust, ts=ts, d_vis_m=vis, d_gust_kmh=gust, d_ts=ts)
    assert not v.ob_bad(hour(10000, 20), limit)
    assert v.ob_bad(hour(800, 10), limit)   # fog
    assert v.ob_bad(hour(10000, 90), limit)  # strong gusts
    assert v.ob_bad(hour(10000, 10, ts=True), limit)
    assert not v.ob_bad(hour(None, None), limit)  # no visibility reported counts as clear


def test_scores_are_the_standard_verification_measures():
    s = v.scores(hits=6, misses=4, false_alarms=14)
    assert (s["pod"], s["far"], s["bias"]) == (0.6, 0.7, 2.0)


def test_validation_file_has_the_checks_of_the_check():
    out = json.loads((ROOT / "data" / "validation.json").read_text(encoding="utf-8"))
    d = out["weather"]["decoder"]
    assert d["reports"] > 0 and d["vis_same"] <= d["vis_both"] and d["hours_same_verdict"] <= d["hours"]
    assert {s["kind"] for s in out["weather"]["samples"]} == {"confirmed", "false_alarm", "missed"}
    for s in out["weather"]["samples"]:
        assert s["closed"] == (s["kind"] != "missed") and all(h["raw"] for h in s["hours"])
    leads = {r["lead"]: r for r in out["lead_time"]["rows"]}
    assert set(leads) == {"archive", "0", "1", "2"}
    assert len({r["airfield_days"] for r in leads.values()}) == 1  # same days for every lead
