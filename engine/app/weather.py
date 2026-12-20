"""Weather: upper wind for flight times, and a 0-1 risk score for safety.

Live source: Open-Meteo forecast (300 hPa wind, CAPE, surface gusts, visibility).
Fallback: a fixed exercise weather picture, labelled as such in the dashboard.

Risk components (each clipped to 0-1, the point risk is the largest):
  thunderstorms     CAPE above 300 J/kg, full risk at 1800 J/kg
  turbulence        300 hPa wind above 130 km/h (jet stream), 0.6 at 260 km/h
  airfield gusts    surface gusts above 40 km/h, full risk at 85 km/h   (airfields only)
  airfield fog      visibility below 5 km, full risk at 800 m            (airfields only)
"""
import math, time
import httpx
from . import config

ASSUMED_WIND = (270.0, 90.0)  # from the west, 90 km/h


def clip(x):
    return max(0.0, min(1.0, x))


def km(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(h))


def grid():
    return [(float(lat), float(lon)) for lat in range(34, 47, 2) for lon in range(0, 31, 3)]


def point_risk(cape, wind300):
    storms = clip((cape - 300) / 1500)
    turbulence = 0.6 * clip((wind300 - 130) / 130)
    return max(storms, turbulence), ("thunderstorms" if storms >= turbulence else "turbulence")


def field_risk(base, gust, visibility):
    gusts = clip((gust - 40) / 45)
    fog = clip((5000 - visibility) / 4200)
    parts = {"en-route weather": base, "gusts": gusts, "low visibility": fog}
    cause = max(parts, key=parts.get)
    return parts[cause], cause


# Exercise weather picture used when the live forecast is unreachable.
CELLS = [  # lat, lon, peak risk, radius (km), cause
    (36.6, 22.9, 0.85, 95, "thunderstorms"),     # line of storms south of the Peloponnese
    (35.9, 25.6, 0.55, 70, "thunderstorms"),     # weaker cell north of Crete
    (39.6, 19.6, 0.60, 120, "turbulence"),       # jet-stream turbulence off Albania
    (43.0, 8.5, 0.50, 150, "turbulence"),        # Ligurian Sea mistral
]
FIELD_WEATHER = {"LGST": (0.62, "gusts"), "LGKC": (0.48, "gusts"), "LGML": (0.35, "low visibility")}


class Weather:
    def __init__(self, samples, fields, source, live):
        self.samples = samples  # dict(lat, lon, wind_from, wind_kmh, risk, cause)
        self.fields = fields    # icao -> dict(risk, cause)
        self.source, self.live = source, live
        self.fetched = time.strftime("%Y-%m-%dT%H:%MZ", time.gmtime())

    # ---- sharing one day's weather between copies of the engine
    def to_dict(self):
        return dict(samples=self.samples, fields=self.fields, source=self.source, live=self.live, fetched=self.fetched)

    @classmethod
    def from_dict(cls, d):
        w = cls(d["samples"], d["fields"], d["source"], d["live"])
        w.fetched = d["fetched"]
        return w

    # ---- wind
    def vector(self, lat, lon):
        s = min(self.samples, key=lambda s: (s["lat"] - lat) ** 2 + (s["lon"] - lon) ** 2)
        to = math.radians(s["wind_from"] + 180)
        return s["wind_kmh"] * math.sin(to), s["wind_kmh"] * math.cos(to)

    # ---- risk
    def risk(self, lat, lon):
        if not self.live:
            best = (0.0, "")
            for clat, clon, peak, radius, cause in CELLS:
                r = peak * math.exp(-((km((lat, lon), (clat, clon)) / radius) ** 2))
                if r > best[0]:
                    best = (r, cause)
            return best
        # inverse-distance weighting of the four nearest forecast points
        near = sorted(self.samples, key=lambda s: (s["lat"] - lat) ** 2 + (s["lon"] - lon) ** 2)[:4]
        w = [1 / max(km((lat, lon), (s["lat"], s["lon"])), 1.0) ** 2 for s in near]
        r = sum(wi * s["risk"] for wi, s in zip(w, near)) / sum(w)
        return r, max(near, key=lambda s: s["risk"])["cause"]

    def field(self, icao):
        return self.fields.get(icao, {"risk": 0.0, "cause": ""})

    def summary(self, airfields):
        cells = []
        for lat in [34 + 0.5 * i for i in range(25)]:
            for lon in [0 + 0.5 * j for j in range(62)]:
                r, cause = self.risk(lat, lon)
                if r >= 0.15:
                    cells.append(dict(lat=lat, lon=lon, risk=round(r, 2), cause=cause))
        return dict(source=self.source, live=self.live, fetched=self.fetched, cell_deg=0.5, cells=cells,
                    fields={a["id"]: dict(risk=round(self.field(a["id"])["risk"], 2), cause=self.field(a["id"])["cause"])
                            for a in airfields})


def assumed(airfields):
    samples = [dict(lat=la, lon=lo, wind_from=ASSUMED_WIND[0], wind_kmh=ASSUMED_WIND[1], risk=0.0, cause="")
               for la, lo in grid()]
    w = Weather(samples, {}, "exercise weather picture (forecast unreachable)", live=False)
    for a in airfields:
        base, _ = w.risk(a["lat"], a["lon"])
        r, cause = FIELD_WEATHER.get(a["id"], (0.0, ""))
        w.fields[a["id"]] = dict(risk=max(r, base), cause=cause if r >= base else "en-route weather")
    return w


def fetch(airfields):
    if not config.LIVE_WIND:
        return assumed(airfields)
    pts = grid() + [(a["lat"], a["lon"]) for a in airfields]
    try:
        res = httpx.get("https://api.open-meteo.com/v1/forecast", timeout=12, params={
            "latitude": ",".join(f"{p[0]:.3f}" for p in pts),
            "longitude": ",".join(f"{p[1]:.3f}" for p in pts),
            "hourly": "wind_speed_300hPa,wind_direction_300hPa,cape,wind_gusts_10m,visibility",
            "forecast_days": 2,
        })
        res.raise_for_status()
        data = res.json()
        hours = range(time.gmtime().tm_hour, time.gmtime().tm_hour + 24)

        def worst(h, key, fn=max):
            vals = [h[key][i] for i in hours if h[key][i] is not None]
            return fn(vals) if vals else 0.0

        samples = []
        for (la, lo), d in zip(pts[:len(grid())], data):
            h = d["hourly"]
            now = time.gmtime().tm_hour
            r, cause = point_risk(worst(h, "cape"), worst(h, "wind_speed_300hPa"))
            samples.append(dict(lat=la, lon=lo, wind_from=float(h["wind_direction_300hPa"][now] or 270),
                                wind_kmh=float(h["wind_speed_300hPa"][now] or 0), risk=r, cause=cause))
        w = Weather(samples, {}, "Open-Meteo forecast, worst of the next 24 h", live=True)
        for a, d in zip(airfields, data[len(grid()):]):
            h = d["hourly"]
            base, _ = point_risk(worst(h, "cape"), worst(h, "wind_speed_300hPa"))
            r, cause = field_risk(base, worst(h, "wind_gusts_10m"), worst(h, "visibility", min) if h.get("visibility") else 10000)
            w.fields[a["id"]] = dict(risk=r, cause=cause)
        return w
    except Exception:
        return assumed(airfields)


# Tolerance options shown in the dashboard.
#   limit         legs whose risk is above this are not flown
#   penalty       routing cost = flight hours x (1 + penalty x risk), so routes bend around weather
#   field_limit   relief airfields whose weather risk is above this receive no sortie
MODES = {
    "off": dict(label="Ignore weather risk", limit=1.01, penalty=0.0, field_limit=1.01),
    "balanced": dict(label="Balanced", limit=0.70, penalty=1.0, field_limit=0.75),
    "cautious": dict(label="Cautious", limit=0.45, penalty=3.0, field_limit=0.55),
}
