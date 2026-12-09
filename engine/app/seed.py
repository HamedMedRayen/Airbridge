"""Uploads the graph to Neo4j with the queries in cypher/seed.cypher."""
import json, re, sys
from neo4j import GraphDatabase
from . import config

BATCH = 500


def steps():
    text = (config.ROOT / "cypher" / "seed.cypher").read_text(encoding="utf-8")
    for block in re.split(r"^// @step ", text, flags=re.M)[1:]:
        name, query = block.split("\n", 1)
        yield name.strip(), query.strip().rstrip(";")


def rows_for(graph, name):
    if name == "legs":
        return [{k: leg[k] for k in ("id", "a", "b", "dist_km")} for leg in graph["legs"]]
    if name == "leg_airspaces":
        return [{"leg": l["id"], "code": c} for l in graph["legs"] for c in l["airspaces"]]
    if name == "leg_zones":
        return [{"leg": l["id"], "zone": z} for l in graph["legs"] for z in l["zones"]]
    if name == "meta":
        return [graph["meta"]]
    return graph[name]


def seed(driver, database, graph, wipe=False, log=print):
    with driver.session(database=database) as session:
        if wipe:
            session.run("MATCH (n) CALL (n) { DETACH DELETE n } IN TRANSACTIONS OF 1000 ROWS").consume()
            log("database emptied")
        for name, query in steps():
            if name == "none":
                session.run(query).consume()
                continue
            rows = rows_for(graph, name)
            for i in range(0, len(rows), BATCH):
                session.run(query, rows=rows[i:i + BATCH]).consume()
            log(f"{name:15} {len(rows):6} rows")


def main():
    if not config.NEO4J_URI:
        sys.exit("NEO4J_URI is missing from .env")
    graph = json.loads(config.GRAPH_JSON.read_text(encoding="utf-8"))
    with GraphDatabase.driver(config.NEO4J_URI, auth=(config.NEO4J_USERNAME, config.NEO4J_PASSWORD)) as driver:
        driver.verify_connectivity()
        seed(driver, config.NEO4J_DATABASE, graph, wipe="--wipe" in sys.argv)
    print("Neo4j upload complete.")


if __name__ == "__main__":
    main()
