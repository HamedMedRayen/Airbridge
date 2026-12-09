import os
from pathlib import Path
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")

NEO4J_URI = os.getenv("NEO4J_URI", "")
NEO4J_USERNAME = os.getenv("NEO4J_USERNAME", "neo4j")
NEO4J_PASSWORD = os.getenv("NEO4J_PASSWORD", "")
NEO4J_DATABASE = os.getenv("NEO4J_DATABASE", "neo4j")
GRAPH_JSON = ROOT / "data" / "graph.json"
DUCKDB_PATH = Path(os.getenv("DUCKDB_PATH", ROOT / "data" / "airbridge.duckdb"))
SOLVER_SECONDS = float(os.getenv("SOLVER_SECONDS", "8"))
LIVE_WIND = os.getenv("LIVE_WIND", "1") == "1"
