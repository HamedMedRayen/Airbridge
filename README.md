# AirBridge: airlift planning under disruption

A decision support tool for a military airlift wing flying earthquake relief.
It plans which aircraft flies where, when and with what cargo, then replans when
a runway is damaged, an airspace closes, a storm forms or an aircraft breaks down,
and shows what each disruption costs. Three AI analysts explain the plan in plain words.

The scenario (Exercise Phoenix Bridge, an earthquake in southern Greece) is fictional.
The airfields, runways, borders and aircraft performance are real public data.

## Run it

You need Python 3.10+ and Node.js 18+.

```bash
npm run setup     # installs Python and Node packages, builds the web app
npm run seed      # uploads the knowledge graph to your Neo4j Aura instance
npm run dev       # starts everything, then open http://localhost:5173
```

`npm run start` serves the built app on http://localhost:4000 instead.
`npm test` checks that plans respect every constraint.

Your Neo4j and Groq keys are already in `.env`. That file is git-ignored; never commit it.

## Live site

https://airbridgeforces.vercel.app runs the whole app on Vercel. `vercel.json` describes three services in one project: the
dashboard (`web`), the gateway (`server`, under `/api`) and the engine (`engine`), which only the gateway can reach.

- The weather forecast is taken once a day and finished plans are kept in a private Vercel Blob store, so a question
  that was already answered that day comes back at once. A nightly job prepares the three normal-day plans.
- `GROQ_API_KEY` and `GROQ_MODEL` are set in the Vercel project settings, not in the repository.
- `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD` (and `NEO4J_DATABASE`) must be set there too for the live site to read
  Neo4j Aura. Without them the engine uses `data/graph.json` (the dashboard then shows no data source).
- After changing the planning model, raise `PLAN_VERSION` in `engine/app/service.py` so stored plans are not reused.

## Architecture

```
React (web, :5173)  →  Node.js gateway (server, :4000)  →  FastAPI engine (engine, :8000)
                              │                                   │
                        Groq gpt-oss-120b                 Neo4j Aura (knowledge graph)
                        3 analyst personas                DuckDB (plan and briefing history)
                                                          OR-Tools CP-SAT, Dijkstra, Bellman-Ford
```

| Part | Role |
|---|---|
| `cypher/seed.cypher` | Upload queries (`npm run seed` runs them in order) |
| `cypher/explore.cypher` | Queries to show the graph in Neo4j during your defence |
| `engine/app/routing.py` | Dijkstra and Bellman-Ford on the leg network, with wind and weather risk |
| `engine/app/weather.py` | Forecast, risk score and the three tolerance options |
| `engine/app/scenario.py` | Applies events, derives every feasible mission and why others fail |
| `engine/app/planner.py` | CP-SAT model for scheduling and loading |
| `engine/app/dispatcher.py` | Hand-planning rule used as a baseline |
| `engine/app/shared.py` | Online only: plans and weather shared between copies of the engine |
| `engine/app/routers/` | FastAPI routes: scenario, routes, plans, briefings |
| `server/src/personas.js` | The analysts' backstories and ground rules |
| `server/src/facts.js` | Computes every number the analysts may quote |
| `web/src/` | React dashboard |
| `scripts/build_data.py` | Rebuilds the data from the public sources |

## The knowledge graph

Nodes: `Airfield`, `Waypoint` (both `Point`), `Leg`, `Airspace`, `WeatherZone`,
`AircraftType`, `Aircraft`, `Cargo`, `Event`, `Scenario`.

Relationships: `(Leg)-[:FROM|TO]->(Point)`, `(Leg)-[:CROSSES]->(Airspace|WeatherZone)`,
`(AircraftType)-[:CAN_LAND_AT]->(Airfield)`, `(Aircraft)-[:IS_TYPE]->(AircraftType)`,
`(Aircraft)-[:BASED_AT]->(Airfield)`, `(Airfield)-[:STOCKS|NEEDS {tonnes}]->(Cargo)`,
`(Event)-[:AFFECTS]->(...)`.

The dashboard's graph explorer adds two relationships derived from the data, so the fuel bases
(Sigonella, Malta, Athens, Chania), which hold no cargo and no aircraft, are not left isolated:
`(Airfield)-[:REFUELS]->(Aircraft)` for every fuel base an aircraft can land at, and
`(Airfield)-[:DIRECT_LEG {km}]->(Airfield)` for airfields joined by a single leg.

Legs are 4,071 segments between a 1° waypoint grid and the airfields. Each one records
which national airspaces and weather zones it crosses (computed from Natural Earth borders).
Closing an airspace or adding a storm removes every leg that crosses it.

## The optimisation model

1. **Routing.** For each aircraft type, Dijkstra finds the fastest route from base to
   each relief airfield. Leg time = distance / ground speed, where ground speed comes
   from true airspeed and the wind (Open-Meteo 300 hPa forecast, or an assumed westerly).
   Bellman-Ford gives the same answer and is used for comparison in the Route lab.
2. **Missions.** For each aircraft and destination, the payload is read from the
   manufacturer's payload/range curve for the distance flown before refuelling, with a
   500 km reserve. If a refuelling stop on the way back carries more per hour, it is used. A fuel base whose
   own weather is above the tolerance's airfield limit is not used as a stop.
   Missions that are impossible keep a reason (runway too short, no cleared route, out of range).
3. **Scheduling (CP-SAT).**
   - Decisions: for each aircraft's k-th sortie, whether it flies, where, when, and tonnes of each cargo.
   - Objective: maximise Σ priority × severity × tonnes, with tonnes arriving on day 2 worth 30% less,
     minus a small fuel cost.
   - Constraints: payload/range limit; one sortie at a time per aircraft; every sortie
     within a 16 h crew duty window; parking capacity at each destination (cumulative
     constraint); no more than the need; no more than the depot stock.
4. **Replanning.** Sorties that started before the disruption are frozen and the rest is
   re-optimised, warm-started from the previous plan.
5. **Weather risk.** Each point gets a risk score from 0 (calm) to 1 (do not fly), from the
   Open-Meteo forecast: thunderstorm energy (CAPE), jet-stream turbulence (300 hPa wind), and at
   airfields surface gusts and visibility. A leg's risk is the worst along it. Three tolerances:

   | Option | Legs not flown | Routing cost | Airfields closed |
   |---|---|---|---|
   | Ignore | none | flight hours | none |
   | Balanced | risk > 0.70 | hours × (1 + risk) | risk > 0.75 |
   | Cautious | risk > 0.45 | hours × (1 + 3 × risk) | risk > 0.55 |

   The dashboard solves all three and shows the trade-off: tonnes delivered against kilometres
   flown in risky weather (risk ≥ 0.4). If the forecast is unreachable, a fixed exercise weather
   picture is used and labelled as such. Each weather snapshot is saved in DuckDB
   (`weather_snapshots`); the graph in Neo4j holds only the static storm zone.
6. **Optimizer against a dispatcher rule.** `engine/app/dispatcher.py` plans the way a person
   might by hand: whenever an aircraft is free, send it to the most urgent unmet need, with the most
   urgent cargo first; wait for the next duty window or a free parking spot if needed. It uses the
   same missions, so only the decisions differ. After a disruption, both continue from the same
   sorties already flown. The rule's plan is also the optimizer's starting solution, so the optimizer
   never does worse. Measured gains on the exercise: 0 to 12% on the priority score and up to 87 t
   more relief; largest when the situation is tight (an aircraft down, a demand surge), smallest
   with a cautious weather tolerance, where few choices remain.
7. **Price of a disruption.** Each disruption is solved alone and then all together. The
   difference from the undisrupted plan is its price. The prices do not simply add up,
   which is worth discussing.

The dashboard has the full set of equations, with this scenario's values, under **Lab → How every number is
calculated** (`web/src/components/Methods.jsx`).

## Validation

`python scripts/validate.py` checks the model against real data and writes `data/validation.json`, shown in the
dashboard on the **Validation** page (downloads are cached in `data/validation_cache/`).

- **Weather score against observations.** For the last 365 days, the airfield score is computed hour by hour from the
  forecasts Open-Meteo actually issued (Historical Forecast API) and from the METARs observed at the same airfields
  (Iowa Environmental Mesonet archive). Result for 2025-12-23 to 2026-12-22 (10 airfields with METARs; Sitia and Milos
  have none): the Balanced rule would close 690 airfield-days, but only 23 % of them had a single observed bad hour,
  and only 3.4 % of the closed hours were really bad. The forecast catches 61 % of the bad hours but 86 % of its bad
  hours never happen (mostly fog). Thunderstorms from CAPE: 28 % of reported storm days caught, 83 % false alarms.
  So weather-cautious plans are pessimistic; closing airfields hour by hour and using TAF/METAR would fix most of it.
- **Checks of the check.** Every raw METAR (148,668 reports) is decoded a second time by our own decoder and
  compared with the archive's numbers: visibility and wind agree on all but one report, and the bad / fine verdict
  differs in 1 of 80,298 hours, so the units and parsing are right (`tests/test_validate.py` also checks the decoder
  on reports with known answers). Three sample days (a confirmed closure, a false alarm, a missed bad day) are shown
  hour by hour with the raw METARs, to verify by hand. The test is repeated with the ICON-EU runs issued 1 and 2 days
  before (Open-Meteo Single Runs API, kept from 2026-04-02): 36 % of bad hours caught 2 days ahead against 38 % for the
  archive, 17 % against 18 % of closed days confirmed. So the lead time is not the problem and the conclusions hold
  for a 48-hour plan (only 80 really bad hours in that period, so a few points either way are chance).
- **Routing.** Dijkstra and Bellman-Ford agree on all 45 (type, base, destination) pairs; routes are a median 0.7 %
  longer than the great circle.
- **Solver.** The 8 s plan is 1.6 % below an 80 s run on the priority score.
- **Sensitivity.** Ground times and cruise speed move the tonnes delivered by about 12 %, payload by 6 %, parking and
  stocks by less than 5 %: real ground times and speeds are the assumptions most worth sourcing.

## The analysts

The LLM never decides anything. Node computes a fact sheet from the plan
(totals, differences from the undisrupted plan, shortfalls, blocked missions and why)
and the analyst may only quote those numbers. The checkbox "Show the data the analyst
receives" displays it, so anyone can check.

- **Col. Hélène Morel**, mission commander: bottom line, main risk, decision left to a human.
- **Maj. Lucas Chen**, logistics officer: tonnes, bottlenecks, fragility.
- **Awa Diallo**, civil liaison: what a mayor or hospital will receive, in everyday words.

## Data and assumptions

- Weather: Open-Meteo forecast (worst value over the next 24 h, applied to the whole 48 h horizon).
- Airfields and runway lengths: OurAirports. Borders: Natural Earth 1:50m.
- Payload/range and cruise speed: Airbus (A400M, C295), OCCAR, USAF and Lockheed Martin (C-130J-30), rounded.
- Assumptions for the exercise: the risk formula and thresholds, the fallback weather picture, minimum runway lengths, fuel burn, loading times, parking,
  depot stocks, needs, and treating national territory as airspace.

## Environment variables

Configured in `.env` (see `.env.example`, `engine/app/config.py`, and `server/src/index.js`):

| Variable | Default | Used by | Description |
|---|---|---|---|
| `NEO4J_URI` | `""` | Engine | Neo4j Aura/Bolt URI |
| `NEO4J_USERNAME` | `"neo4j"` | Engine | Neo4j username |
| `NEO4J_PASSWORD` | `""` | Engine | Neo4j password |
| `NEO4J_DATABASE` | `"neo4j"` | Engine | Target Neo4j database name |
| `GROQ_API_KEY` | `""` | Server | Groq API key for the three AI analysts |
| `GROQ_MODEL` | `"openai/gpt-oss-120b"` | Server | Groq model ID used for analyst briefings |
| `ENGINE_URL` | `"http://127.0.0.1:8000"` | Server | Base URL of the FastAPI engine |
| `PORT` | `4000` | Server | Port for the Express gateway |
| `SOLVER_SECONDS` | `8` | Engine | CP-SAT time limit in seconds per solve (baseline uses `1.5x`) |
| `LIVE_WIND` | `"1"` | Engine | `"1"` fetches Open-Meteo forecast; any other value uses the fallback weather picture |
| `BLOB_STORE_ID` / `BLOB_READ_WRITE_TOKEN` | `""` | Engine | Set by Vercel; turns on storage shared between copies of the engine |
| `DUCKDB_PATH` | `data/airbridge.duckdb` | Engine | Path to the DuckDB database storing plans, weather snapshots, and briefings |

## Data variables

The tables in `data/csv/` (and `data/graph.json` / Neo4j) use the following fields:

| File / Node | Fields |
|---|---|
| `airfields.csv` (`Airfield`) | `id`, `icao`, `name`, `country`, `lat`, `lon`, `runway_m` (longest open runway in m), `surface`, `role` (`depot`, `support`, `relief`), `parking` (max simultaneous aircraft), `fuel` (refuelling available), `severity` (relief urgency multiplier) |
| `waypoints.csv` (`Waypoint`) | `id`, `lat`, `lon` (1° grid points) |
| `legs.csv` (`Leg`) | `id`, `a`, `b` (endpoint IDs), `dist_km`, `airspaces` (crossed country codes), `zones` (crossed `WeatherZone` IDs) |
| `airspaces.csv` (`Airspace`) | `code` (ISO code), `name`, `cleared` (initially cleared for overflight) |
| `weather_zones.csv` (`WeatherZone`) | `id`, `name`, `lat`, `lon`, `radius_km` |
| `aircraft_types.csv` (`AircraftType`) | `code`, `name`, `cruise_kmh`, `max_payload_t`, `min_runway_m`, `fuel_burn_tph`, `load_min`, `offload_min`, `pr_payload_t`, `pr_range_km` (payload/range curve points) |
| `aircraft.csv` (`Aircraft`) | `tail`, `type` (`AircraftType.code`), `base` (home `Airfield.id`) |
| `cargo.csv` (`Cargo`) | `code` (`MED`, `WAT`, `SHE`), `name`, `priority` |
| `stock.csv` (`STOCKS`) | `airfield`, `cargo`, `tonnes` |
| `needs.csv` (`NEEDS`) | `airfield`, `cargo`, `tonnes` |
| `events.csv` (`Event`) | `id`, `type` (`RUNWAY_DAMAGE`, `AIRSPACE_CLOSED`, `STORM`, `AIRCRAFT_DOWN`, `DEMAND_SURGE`), `title`, `detail`, `target`, `value` |
| `Scenario` (`meta` in `graph.json`) | `scenario`, `horizon_days` (`2`), `duty_hours` (`16`), `sources` |

## Model, weather, and storage parameters

- **Mission & time step (`engine/app/scenario.py`):** `RESERVE_KM = 500`, `REFUEL_MIN = 60`, `STEP_MIN = 10` (10-minute scheduling step).
- **Weather risk (`engine/app/weather.py`):** Point and airfield risk is the max of clipped 0–1 components:
  - `thunderstorms`: `(CAPE - 300) / 1500`
  - `turbulence`: `0.6 * (wind_300hPa - 130) / 130`
  - Airfield `gusts`: `(gust - 40) / 45`
  - Airfield `low visibility`: `(5000 - visibility) / 4200`
  - Fallback wind when forecast is disabled/unreachable: `ASSUMED_WIND = (270.0, 90.0)` (westerly at 90 km/h).
  - Tolerance keys (`MODES`): `off`, `balanced`, `cautious`.
- **CP-SAT solver (`engine/app/planner.py`):**
  - `DAY = 144` steps (24 h), `LATE_FACTOR = 0.7` (tonnes starting on day 2+ keep 70% of weight).
  - Per-sortie variables: `active` (flown), `late` (after day 1), `start`/`end` (step indices), `x[dest]` (destination choice), `y` (tonnes loaded), `z` (late tonnes).
  - Weights: `priority * severity * 10`; objective maximizes `10 * weight * y` minus late penalty, `fuel_t * 20`, and `start` (tie-breaker to depart early).
- **DuckDB tables (`engine/app/store.py`):** `plans`, `weather_snapshots`, and `briefings`.
