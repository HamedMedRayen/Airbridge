"""DuckDB history of plans and analyst briefings."""
import json, threading, uuid
from datetime import datetime, timezone
import duckdb
from . import config


class Store:
    def __init__(self, path=None):
        path = path or config.DUCKDB_PATH
        self.lock = threading.Lock()
        self.db = duckdb.connect(str(path))
        self.db.execute("""CREATE TABLE IF NOT EXISTS plans (
            id VARCHAR PRIMARY KEY, created TIMESTAMP, events VARCHAR, now_hours DOUBLE,
            delivered_t DOUBLE, score DOUBLE, fuel_t DOUBLE, payload VARCHAR)""")
        self.db.execute("""CREATE TABLE IF NOT EXISTS weather_snapshots (
            created TIMESTAMP, source VARCHAR, live BOOLEAN, cells INTEGER, max_risk DOUBLE, payload VARCHAR)""")
        self.db.execute("""CREATE TABLE IF NOT EXISTS briefings (
            created TIMESTAMP, plan_id VARCHAR, persona VARCHAR, question VARCHAR, answer VARCHAR)""")

    def _now(self):
        return datetime.now(timezone.utc).replace(tzinfo=None)

    def save_plan(self, plan, plan_id=None):
        plan["id"] = plan_id or uuid.uuid4().hex[:8]
        m = plan["metrics"]
        with self.lock:
            self.db.execute("INSERT OR REPLACE INTO plans VALUES (?,?,?,?,?,?,?,?)", [
                plan["id"], self._now(), ",".join(plan["events"] + [f"risk:{plan['risk']}"]), plan["now_hours"],
                m["delivered_t"], m["score"], m["fuel_t"], json.dumps(plan)])
        return plan

    def save_weather(self, summary):
        with self.lock:
            self.db.execute("INSERT INTO weather_snapshots VALUES (?,?,?,?,?,?)", [
                self._now(), summary["source"], summary["live"], len(summary["cells"]),
                max([c["risk"] for c in summary["cells"]] or [0]), json.dumps(summary)])
        self.weather = summary

    def plan(self, plan_id):
        with self.lock:
            row = self.db.execute("SELECT payload FROM plans WHERE id = ?", [plan_id]).fetchone()
        return json.loads(row[0]) if row else None

    def history(self, limit=12):
        with self.lock:
            rows = self.db.execute("""SELECT id, created, events, now_hours, delivered_t, score, fuel_t
                                      FROM plans ORDER BY created DESC LIMIT ?""", [limit]).fetchall()
        return [dict(id=r[0], created=r[1].isoformat() + "Z", events=r[2].split(",") if r[2] else [],
                     now_hours=r[3], delivered_t=r[4], score=r[5], fuel_t=r[6]) for r in rows]

    def save_briefing(self, plan_id, persona, question, answer):
        with self.lock:
            self.db.execute("INSERT INTO briefings VALUES (?,?,?,?,?)",
                            [self._now(), plan_id, persona, question, answer])
