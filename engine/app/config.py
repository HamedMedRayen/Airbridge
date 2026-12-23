import os
from pathlib import Path
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")

NEO4J_URI = os.getenv("NEO4J_URI", "")
NEO4J_USERNAME = os.getenv("NEO4J_USERNAME", "neo4j")
NEO4J_PASSWORD = os.getenv("NEO4J_PASSWORD", "")
NEO4J_DATABASE = os.getenv("NEO4J_DATABASE", "neo4j")
# Online only the engine folder is packaged, with a copy of the data inside it (see vercel.json).
DATA = ROOT / "data" if (ROOT / "data" / "graph.json").exists() else Path(__file__).resolve().parents[1] / "data"
GRAPH_JSON = DATA / "graph.json"
MAP_JSON = DATA / "map.json"
VALIDATION_JSON = DATA / "validation.json"  # written by scripts/validate.py
SHARED_STORAGE = bool(os.getenv("BLOB_STORE_ID") or os.getenv("BLOB_READ_WRITE_TOKEN"))
# online the disk is read-only and plans are kept in shared storage, so the history only lives in memory
DUCKDB_PATH = os.getenv("DUCKDB_PATH") or (":memory:" if SHARED_STORAGE else ROOT / "data" / "airbridge.duckdb")
SOLVER_SECONDS = float(os.getenv("SOLVER_SECONDS", "8"))
LIVE_WIND = os.getenv("LIVE_WIND", "1") == "1"
