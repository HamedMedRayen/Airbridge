// Upload queries for the AirBridge knowledge graph.
// Format: "// @step <parameter>" names the list (from data/graph.json) bound to $rows.
// Run them with: npm run seed

// @step none
CREATE CONSTRAINT point_id IF NOT EXISTS FOR (p:Point) REQUIRE p.id IS UNIQUE;

// @step none
CREATE CONSTRAINT leg_id IF NOT EXISTS FOR (l:Leg) REQUIRE l.id IS UNIQUE;

// @step none
CREATE CONSTRAINT airspace_code IF NOT EXISTS FOR (a:Airspace) REQUIRE a.code IS UNIQUE;

// @step none
CREATE CONSTRAINT tail IF NOT EXISTS FOR (a:Aircraft) REQUIRE a.tail IS UNIQUE;

// @step airfields
UNWIND $rows AS r
MERGE (a:Point {id: r.id})
SET a:Airfield, a += r;

// @step waypoints
UNWIND $rows AS r
MERGE (w:Point {id: r.id})
SET w:Waypoint, w += r;

// @step airspaces
UNWIND $rows AS r
MERGE (s:Airspace {code: r.code})
SET s.name = r.name, s.cleared = r.cleared;

// @step zones
UNWIND $rows AS r
MERGE (z:WeatherZone {id: r.id})
SET z += r;

// @step legs
UNWIND $rows AS r
MATCH (a:Point {id: r.a})
MATCH (b:Point {id: r.b})
MERGE (l:Leg {id: r.id})
SET l.dist_km = r.dist_km
MERGE (l)-[:FROM]->(a)
MERGE (l)-[:TO]->(b);

// @step leg_airspaces
UNWIND $rows AS r
MATCH (l:Leg {id: r.leg})
MATCH (s:Airspace {code: r.code})
MERGE (l)-[:CROSSES]->(s);

// @step leg_zones
UNWIND $rows AS r
MATCH (l:Leg {id: r.leg})
MATCH (z:WeatherZone {id: r.zone})
MERGE (l)-[:CROSSES]->(z);

// @step aircraft_types
UNWIND $rows AS r
MERGE (t:AircraftType {code: r.code})
SET t += r;

// @step aircraft
UNWIND $rows AS r
MATCH (t:AircraftType {code: r.type})
MATCH (b:Airfield {id: r.base})
MERGE (a:Aircraft {tail: r.tail})
MERGE (a)-[:IS_TYPE]->(t)
MERGE (a)-[:BASED_AT]->(b);

// @step cargo
UNWIND $rows AS r
MERGE (c:Cargo {code: r.code})
SET c += r;

// @step stock
UNWIND $rows AS r
MATCH (a:Airfield {id: r.airfield})
MATCH (c:Cargo {code: r.cargo})
MERGE (a)-[s:STOCKS]->(c)
SET s.tonnes = r.tonnes;

// @step needs
UNWIND $rows AS r
MATCH (a:Airfield {id: r.airfield})
MATCH (c:Cargo {code: r.cargo})
MERGE (a)-[n:NEEDS]->(c)
SET n.tonnes = r.tonnes;

// @step events
UNWIND $rows AS r
MERGE (e:Event {id: r.id})
SET e += r;

// @step meta
UNWIND $rows AS r
MERGE (s:Scenario {id: 'current'})
SET s += r;

// @step none
MATCH (t:AircraftType), (a:Airfield)
WHERE a.runway_m >= t.min_runway_m
MERGE (t)-[:CAN_LAND_AT]->(a);

// @step none
MATCH (e:Event), (a:Airfield {id: e.target}) MERGE (e)-[:AFFECTS]->(a);

// @step none
MATCH (e:Event), (s:Airspace {code: e.target}) MERGE (e)-[:AFFECTS]->(s);

// @step none
MATCH (e:Event), (z:WeatherZone {id: e.target}) MERGE (e)-[:AFFECTS]->(z);

// @step none
MATCH (e:Event), (a:Aircraft {tail: e.target}) MERGE (e)-[:AFFECTS]->(a);
