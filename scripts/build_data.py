"""Builds data/graph.json and data/map.json from public datasets.

Sources: OurAirports (airfields, runways) and Natural Earth (country borders).
Only needed if you want to change the scenario: the outputs are already included.
"""
import csv, json, math, urllib.request
from pathlib import Path
from shapely.geometry import shape, box, Point, mapping
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
RAW.mkdir(parents=True, exist_ok=True)
SOURCES = {
    "airports.csv": "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv",
    "runways.csv": "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/runways.csv",
    "countries.geojson": "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson",
}
BBOX = (-2.0, 32.0, 31.0, 50.0)          # lon_min, lat_min, lon_max, lat_max
CLEARED = {"FR", "IT", "GR", "MT"}        # overflight clearance held in the exercise

# icao: (role, parking spots for relief aircraft, fuel available, severity)
AIRFIELDS = {
    "LFMI": ("depot", 6, True, 0), "LIBR": ("depot", 4, True, 0), "LGEL": ("depot", 3, True, 0),
    "LICZ": ("support", 3, True, 0), "LMML": ("support", 2, True, 0), "LGAV": ("support", 3, True, 0),
    "LGSA": ("support", 2, True, 0),
    "LGKL": ("relief", 2, False, 1.5), "LGIR": ("relief", 3, False, 1.0), "LGST": ("relief", 1, False, 1.1),
    "LGKC": ("relief", 1, False, 1.3), "LGML": ("relief", 1, False, 1.2),
}
# payload (t) against unrefuelled range (km): public manufacturer / air force figures, rounded.
# Fuel burn, runway minima and ground times are planning assumptions made for this exercise.
AIRCRAFT_TYPES = [
    dict(code="A400M", name="Airbus A400M Atlas", cruise_kmh=750, max_payload_t=37, min_runway_m=1500,
         fuel_burn_tph=4.5, load_min=90, offload_min=60, pr_payload_t=[0, 20, 30, 37], pr_range_km=[8900, 6300, 4450, 3300]),
    dict(code="C130J", name="Lockheed C-130J-30 Hercules", cruise_kmh=640, max_payload_t=19, min_runway_m=1200,
         fuel_burn_tph=2.6, load_min=60, offload_min=45, pr_payload_t=[0, 16, 19], pr_range_km=[6800, 3890, 3000]),
    dict(code="C295", name="Airbus C295", cruise_kmh=450, max_payload_t=9, min_runway_m=900,
         fuel_burn_tph=0.9, load_min=45, offload_min=30, pr_payload_t=[0, 3, 6, 9], pr_range_km=[5750, 5000, 3700, 1500]),
]
AIRCRAFT = [
    ("ATLAS-01", "A400M", "LFMI"), ("ATLAS-02", "A400M", "LFMI"),
    ("HERC-01", "C130J", "LIBR"), ("CASA-01", "C295", "LGEL"),
]
CARGO = [dict(code="MED", name="Medical supplies", priority=10), dict(code="WAT", name="Water and food", priority=6),
         dict(code="SHE", name="Shelter", priority=3)]
STOCK = {"LFMI": (60, 200, 180), "LIBR": (40, 120, 100), "LGEL": (10, 40, 20)}
NEEDS = {"LGKL": (45, 110, 90), "LGIR": (15, 50, 60), "LGST": (12, 30, 30), "LGKC": (10, 24, 20), "LGML": (6, 12, 9)}
EVENTS = [
    dict(id="runway_kalamata", type="RUNWAY_DAMAGE", title="Aftershock damages Kalamata runway",
         detail="Usable runway at Kalamata falls to 1250 m.", target="LGKL", value=1250),
    dict(id="italy_airspace", type="AIRSPACE_CLOSED", title="Italian overflight clearance suspended",
         detail="Aircraft not based in Italy must route around Italian territory.", target="IT", value=0),
    dict(id="ionian_storm", type="STORM", title="Storm cell over the Ionian Sea",
         detail="No flight within 230 km of the storm centre.", target="STORM-IONIAN", value=0),
    dict(id="atlas02_down", type="AIRCRAFT_DOWN", title="ATLAS-02 unserviceable",
         detail="Engine fault: ATLAS-02 cannot start any new sortie.", target="ATLAS-02", value=0),
    dict(id="crete_medical", type="DEMAND_SURGE", title="Medical surge at Heraklion",
         detail="Heraklion hospitals request 20 t more medical supplies.", target="LGIR", value=20),
]
ZONES = [dict(id="STORM-IONIAN", name="Ionian storm cell", lat=37.4, lon=18.9, radius_km=230)]


def haversine(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(h))


def fetch():
    for name, url in SOURCES.items():
        if not (RAW / name).exists():
            print("downloading", name)
            urllib.request.urlretrieve(url, RAW / name)


def main():
    fetch()
    airports = {r["ident"]: r for r in csv.DictReader(open(RAW / "airports.csv", encoding="utf-8"))}
    runways = {}
    for r in csv.DictReader(open(RAW / "runways.csv", encoding="utf-8")):
        if r["closed"] == "1" or not r["length_ft"]:
            continue
        length = round(float(r["length_ft"]) * 0.3048)
        if length > runways.get(r["airport_ident"], (0, ""))[0]:
            runways[r["airport_ident"]] = (length, r["surface"])

    airfields = []
    for icao, (role, parking, fuel, severity) in AIRFIELDS.items():
        a = airports[icao]
        airfields.append(dict(id=icao, icao=icao, name=a["name"], country=a["iso_country"],
                              lat=round(float(a["latitude_deg"]), 4), lon=round(float(a["longitude_deg"]), 4),
                              runway_m=runways[icao][0], surface=runways[icao][1], role=role,
                              parking=parking, fuel=fuel, severity=severity))

    # ---- airspaces (national territory, a simplification of real flight information regions)
    geo = json.load(open(RAW / "countries.geojson", encoding="utf-8"))
    window = box(*BBOX)
    codes, names, geoms = [], [], []
    for f in geo["features"]:
        p = f["properties"]
        g = shape(f["geometry"]).buffer(0).intersection(window)
        if g.is_empty:
            continue
        code = p.get("ISO_A2_EH") or p.get("ISO_A2")
        if not code or code == "-99":
            code = p.get("ADM0_A3")
        codes.append(code); names.append(p.get("NAME")); geoms.append(g)
    tree = STRtree(geoms)

    # ---- routing network: 1-degree waypoint grid, 16 headings
    waypoints = {}
    for lat in range(33, 50):
        for lon in range(-1, 31):
            waypoints[(lat, lon)] = dict(id=f"W{lat:02d}_{lon:+03d}", lat=float(lat), lon=float(lon))
    pairs = []
    steps = [(0, 1), (1, 0), (1, 1), (1, -1), (1, 2), (2, 1), (1, -2), (2, -1)]
    for (lat, lon), w in waypoints.items():
        for dy, dx in steps:
            n = waypoints.get((lat + dy, lon + dx))
            if n:
                pairs.append((w, n))
    for i, a in enumerate(airfields):
        near = sorted(waypoints.values(), key=lambda w: haversine((a["lat"], a["lon"]), (w["lat"], w["lon"])))[:10]
        pairs += [(a, w) for w in near]
        pairs += [(a, b) for b in airfields[i + 1:] if haversine((a["lat"], a["lon"]), (b["lat"], b["lon"])) < 450]

    legs, used = [], set()
    for k, (a, b) in enumerate(pairs):
        d = haversine((a["lat"], a["lon"]), (b["lat"], b["lon"]))
        n = max(2, int(d // 8))
        crossed, zones = set(), set()
        for s in range(n + 1):
            t = s / n
            lat, lon = a["lat"] + (b["lat"] - a["lat"]) * t, a["lon"] + (b["lon"] - a["lon"]) * t
            pt = Point(lon, lat)
            for idx in tree.query(pt):
                if geoms[idx].contains(pt):
                    crossed.add(codes[idx])
            for z in ZONES:
                if haversine((lat, lon), (z["lat"], z["lon"])) <= z["radius_km"]:
                    zones.add(z["id"])
        used |= crossed
        legs.append(dict(id=f"L{k:05d}", a=a["id"], b=b["id"], dist_km=round(d, 1),
                         airspaces=sorted(crossed), zones=sorted(zones)))

    airspaces = [dict(code=c, name=n, cleared=c in CLEARED) for c, n in zip(codes, names) if c in used]
    graph = dict(
        meta=dict(scenario="Exercise PHOENIX BRIDGE (fictional)", horizon_days=2, duty_hours=16,
                  sources=["OurAirports", "Natural Earth 1:50m", "Airbus / OCCAR / USAF published performance"]),
        airfields=airfields, waypoints=list(waypoints.values()), legs=legs, airspaces=airspaces,
        zones=ZONES, aircraft_types=AIRCRAFT_TYPES,
        aircraft=[dict(tail=t, type=ty, base=b) for t, ty, b in AIRCRAFT], cargo=CARGO,
        stock=[dict(airfield=k, cargo=c["code"], tonnes=v) for k, vals in STOCK.items() for c, v in zip(CARGO, vals)],
        needs=[dict(airfield=k, cargo=c["code"], tonnes=v) for k, vals in NEEDS.items() for c, v in zip(CARGO, vals)],
        events=EVENTS,
    )
    (ROOT / "data" / "graph.json").write_text(json.dumps(graph, separators=(",", ":")), encoding="utf-8")

    features = []
    for c, n, g in zip(codes, names, geoms):
        s = g.simplify(0.04)
        features.append(dict(type="Feature", properties=dict(code=c, name=n, cleared=c in CLEARED), geometry=mapping(s)))
    (ROOT / "data" / "map.json").write_text(
        json.dumps(dict(type="FeatureCollection", bbox=BBOX, features=features), separators=(",", ":")), encoding="utf-8")
    print(f"{len(airfields)} airfields, {len(waypoints)} waypoints, {len(legs)} legs, {len(airspaces)} airspaces")


if __name__ == "__main__":
    main()
