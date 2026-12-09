// Paste these into Neo4j Query to explore the graph (useful for your defence).

// 1. Which aircraft types can land at each disaster-area airfield?
MATCH (a:Airfield {role: 'relief'})
OPTIONAL MATCH (t:AircraftType)-[:CAN_LAND_AT]->(a)
RETURN a.name AS airfield, a.runway_m AS runway_m, collect(t.code) AS usable_by
ORDER BY runway_m;

// 2. What is needed, where, and how urgent?
MATCH (a:Airfield)-[n:NEEDS]->(c:Cargo)
RETURN a.name AS airfield, c.name AS cargo, n.tonnes AS tonnes, c.priority * a.severity AS weight
ORDER BY weight DESC;

// 3. Which legs cross the Ionian storm?
MATCH (l:Leg)-[:CROSSES]->(z:WeatherZone {id: 'STORM-IONIAN'})
RETURN count(l) AS blocked_legs;

// 4. The fleet and where it is based
MATCH (b:Airfield)<-[:BASED_AT]-(a:Aircraft)-[:IS_TYPE]->(t:AircraftType)
RETURN a.tail, t.name, b.name;

// 5. A visual slice of the graph around Kalamata
MATCH p = (:Airfield {id: 'LGKL'})<-[:FROM]-(:Leg)-[:CROSSES]->(:Airspace)
RETURN p LIMIT 25;
