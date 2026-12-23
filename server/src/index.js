import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import express from "express";
import { COMPARER, PERSONAS } from "./personas.js";
import { buildComparison, buildFacts } from "./facts.js";
import { brief } from "./analyst.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
dotenv.config({ path: path.join(ROOT, ".env") });
const ENGINE = (process.env.ENGINE_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
const ONLINE = Boolean(process.env.VERCEL);

async function engine(route, options = {}) {
  const res = await fetch(ENGINE + route, {
    ...options,
    headers: { "content-type": "application/json" },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = null; }
  if (!res.ok || data === null) {
    // Online the platform answers for the engine when it is cold, overloaded or too slow (HTML or plain text, not JSON).
    const message = data?.detail
      || (res.status === 504 || res.status === 408 ? "The planning engine took too long to answer. Please try again: the next try reuses its work."
        : !res.ok ? `The planning engine answered with an error (${res.status}).`
          : "The planning engine sent an unreadable answer.");
    console.error(`engine ${route}: ${res.status} ${text.slice(0, 200)}`);
    throw Object.assign(new Error(message), { status: res.ok ? 502 : res.status });
  }
  return data;
}

const app = express();
app.use(express.json({ limit: "1mb" }));
const wrap = (fn) => (req, res) => fn(req, res).catch((e) =>
  res.status(e.status || 502).json({ error: e.cause?.code === "ECONNREFUSED" ? "The planning engine is not running on " + ENGINE : e.message }));

// The public site shares one AI key, so each visitor gets a fair number of questions per minute.
const ASKS_PER_MINUTE = 10;
const asks = new Map();
function askLimit(req, res, next) {
  if (!ONLINE) return next();
  const now = Date.now(), who = req.headers["x-real-ip"] || req.ip;
  if (asks.size > 5000) asks.clear();
  const recent = (asks.get(who) || []).filter((t) => now - t < 60_000);
  if (recent.length >= ASKS_PER_MINUTE) return res.status(429).json({ error: "Too many questions at once. Please wait a minute and ask again." });
  asks.set(who, [...recent, now]);
  if (String(req.body?.question || "").length > 600) return res.status(400).json({ error: "Please keep the question under 600 characters." });
  next();
}

app.get("/api/health", wrap(async (_req, res) => {
  const s = await engine("/scenario");
  res.json({ engine: "up", graph: s.source, warning: s.warning, groq: Boolean(process.env.GROQ_API_KEY) });
}));
app.get("/api/scenario", wrap(async (_req, res) => res.json(await engine("/scenario"))));
app.get("/api/weather", wrap(async (_req, res) => res.json(await engine("/weather"))));
app.get("/api/plans/risk-cost", wrap(async (_req, res) => res.json(await engine("/plans/risk-cost"))));
app.get("/api/validation", wrap(async (_req, res) => res.json(await engine("/validation"))));
app.get("/api/map", wrap(async (_req, res) => res.json(await engine("/map"))));
app.get("/api/graph", wrap(async (req, res) => {
  const qs = new URLSearchParams(req.query).toString();
  res.json(await engine(`/graph${qs ? `?${qs}` : ""}`));
}));
if (!ONLINE) app.post("/api/reload", wrap(async (_req, res) => res.json(await engine("/reload", { method: "POST" }))));
app.post("/api/plans", wrap(async (req, res) => res.json(await engine("/plans", { method: "POST", body: req.body }))));
app.post("/api/plans/price", wrap(async (req, res) => res.json(await engine("/plans/price", { method: "POST", body: req.body }))));
app.get("/api/plans/:id/versus-rule", wrap(async (req, res) => res.json(await engine(`/plans/${req.params.id}/versus-rule`))));
app.get("/api/plans", wrap(async (_req, res) => res.json(await engine("/plans"))));
app.get("/api/plans/:id", wrap(async (req, res) => res.json(await engine(`/plans/${encodeURIComponent(req.params.id)}`))));
app.post("/api/routes/compare", wrap(async (req, res) => res.json(await engine("/routes/compare", { method: "POST", body: req.body }))));

app.get("/api/analysts", (_req, res) =>
  res.json(Object.values(PERSONAS).map(({ id, name, role, voice, backstory }) => ({ id, name, role, voice, backstory }))));

// The comparison analyst on the Impact page: two plans side by side.
app.get("/api/comparer", (_req, res) => {
  const { id, name, role, voice, backstory } = COMPARER;
  res.json({ id, name, role, voice, backstory });
});
async function comparison(a, b) {
  if (!a?.plan_id || !b?.plan_id) throw Object.assign(new Error("two plans are needed"), { status: 400 });
  const [scenario, pa, pb] = await Promise.all([engine("/scenario"), engine(`/plans/${a.plan_id}`), engine(`/plans/${b.plan_id}`)]);
  return buildComparison(scenario, { label: a.label || "Scenario A", plan: pa.plan }, { label: b.label || "Scenario B", plan: pb.plan });
}
app.post("/api/comparer/facts", wrap(async (req, res) => res.json(await comparison(req.body.a, req.body.b))));
app.post("/api/comparer/brief", askLimit, wrap(async (req, res) => {
  const facts = await comparison(req.body.a, req.body.b);
  res.setHeader("content-type", "text/plain; charset=utf-8");
  res.setHeader("cache-control", "no-cache");
  try {
    await brief(COMPARER, facts, req.body.question || "Compare these two scenarios for me.", (t) => res.write(t));
  } catch (e) {
    res.write(`\n[Analyst unavailable: ${e.message}]`);
  }
  res.end();
}));

app.post("/api/analysts/:id/brief", askLimit, wrap(async (req, res) => {
  const { plan_id, question = "" } = req.body;
  if (!PERSONAS[req.params.id]) return res.status(404).json({ error: "unknown analyst" });
  const [scenario, { plan, baseline }, versus] = await Promise.all([
    engine("/scenario"), engine(`/plans/${plan_id}`), engine(`/plans/${plan_id}/versus-rule`).catch(() => null)]);
  const facts = buildFacts(scenario, plan, baseline, versus);
  res.setHeader("content-type", "text/plain; charset=utf-8");
  res.setHeader("cache-control", "no-cache");
  try {
    const answer = await brief(req.params.id, facts, question, (t) => res.write(t));
    res.end();
    engine("/briefings", { method: "POST", body: { plan_id, persona: req.params.id, question, answer } }).catch(() => {});
  } catch (e) {
    if (!res.headersSent || res.writableLength === 0) res.write(`\n[Analyst unavailable: ${e.message}]`);
    res.end();
  }
}));

app.get("/api/analysts/facts/:plan_id", wrap(async (req, res) => {
  const [scenario, { plan, baseline }, versus] = await Promise.all([
    engine("/scenario"), engine(`/plans/${req.params.plan_id}`), engine(`/plans/${req.params.plan_id}/versus-rule`).catch(() => null)]);
  res.json(buildFacts(scenario, plan, baseline, versus));
}));

// Unknown API paths answer in JSON, so the dashboard can show the message instead of failing to read an HTML page.
app.use("/api", (req, res) => res.status(404).json({ error: `No such API route: ${req.method} ${req.originalUrl}` }));

const dist = path.join(ROOT, "web", "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT || 4000);
app.listen(port, () => console.log(`AirBridge server on http://localhost:${port} (engine ${ENGINE})`));
