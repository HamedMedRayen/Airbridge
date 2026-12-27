// UI smoke tests: every section, control and number of the dashboard is still there, and IRIS / the guide work.
// The API is replaced by real responses recorded from the engine (tests/fixtures).
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import scenario from "./fixtures/scenario.json";
import map from "./fixtures/map.json";
import analysts from "./fixtures/analysts.json";
import weather from "./fixtures/weather.json";
import plan from "./fixtures/plan.json";
import versus from "./fixtures/versus.json";
import riskCost from "./fixtures/plans-risk-cost.json";
import graph from "./fixtures/graph.json";
import facts from "./fixtures/facts.json";
import validation from "./fixtures/validation.json";

vi.mock("../src/api.js", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    api: {
      scenario: vi.fn(async () => scenario),
      map: vi.fn(async () => map),
      analysts: vi.fn(async () => analysts),
      weather: vi.fn(async () => weather),
      validation: vi.fn(async () => validation),
      plan: vi.fn(async () => plan),
      riskCost: vi.fn(async () => riskCost),
      versusRule: vi.fn(async () => versus),
      graph: vi.fn(async () => graph),
      facts: vi.fn(async () => facts),
      price: vi.fn(async () => []),
      compare: vi.fn(async () => ({ found: false })),
      brief: vi.fn(async (_who, _plan, _q, onText) => { onText("Le CASA-01 vole vers les pistes courtes."); }),
      comparer: vi.fn(async () => ({ id: "varga", name: "Dr. Inès Varga", role: "What-if analyst", voice: "Calm.", backstory: "Former catastrophe modeller." })),
      comparerFacts: vi.fn(async () => ({ b_minus_a: { delivered_t: -40 } })),
      comparerBrief: vi.fn(async (_a, _b, _q, onText) => { onText("Scenario B leaves Kalamata 40 t short."); }),
    },
  };
});

import App from "../src/App.jsx";
import { api } from "../src/api.js";

// The app shows one full-screen view at a time; this opens one the way the top bar does (by its URL hash).
async function go(id) {
  act(() => { window.location.hash = id; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  await waitFor(() => expect(document.getElementById(`view-${id}`).hidden).toBe(false));
}

async function renderApp() {
  const utils = render(<App />);
  await screen.findByText(/Aid delivered by airfield/);
  await waitFor(() => expect(screen.getAllByText("Neo4j Bloom explorer").length).toBeGreaterThan(0));
  return utils;
}

describe("AirBridge dashboard", () => {
  beforeEach(() => { document.body.className = ""; window.history.replaceState(null, "", "/"); });

  it("keeps all 10 sections", async () => {
    await renderApp();
    for (const id of ["planner", "map", "results", "schedule", "impact", "weather-tradeoff", "lab", "routes", "advisors", "graph"]) {
      expect(document.getElementById(id), id).not.toBeNull();
    }
    for (const title of ["Mission planner", "Flight schedule (48 hours)", "What if…?", "Weather safety trade-off",
      "Smart plan vs. manual rule of thumb", "Route finder (algorithm comparison)", "Ask an AI advisor", "Neo4j Bloom explorer"]) {
      expect(screen.getAllByText(title).length, title).toBeGreaterThan(0);
    }
  });

  it("keeps every planner control", async () => {
    await renderApp();
    await go("mission");
    const planner = within(document.getElementById("planner"));
    for (const t of ["Scenario", "Speed first", "Balanced", "Safety first", "Departure country",
      "Arrival country", "Disruptions", "Normal day", "Runway hit", "Storm + airspace", "All problems"]) planner.getByText(t);
    expect(planner.getAllByRole("checkbox")).toHaveLength(scenario.events.length);
    expect(scenario.events.length).toBe(5);
    planner.getByRole("slider");
    planner.getByText("Run plan");
    expect(planner.queryByText(/Compare cost/)).toBeNull(); // comparing lives on the Impact page now
    screen.getByText("System info");
    expect(document.querySelector(".actions + p")).toBeNull(); // the stray "0" under the buttons is gone
  });

  it("keeps the map legend, blocked area key and weather toggle", async () => {
    await renderApp();
    const m = within(document.getElementById("map"));
    for (const t of ["ATLAS-01", "ATLAS-02", "CASA-01", "HERC-01", "Blocked area", "Supply / fuel base"]) m.getByText(t);
    const toggle = m.getByLabelText("Show weather overlay");
    expect(document.querySelector(".risk-layer")).not.toBeNull();
    fireEvent.click(toggle);
    expect(document.querySelector(".risk-layer")).toBeNull();
  });

  it("shows every result number, and the hero tiles repeat four of them", async () => {
    await renderApp();
    const m = plan.plan.metrics;
    const results = document.getElementById("results").textContent;
    for (const t of ["94%", "492 / 523 t", "88 / 88 t", "264 t", "Round-trip flights", "25", "16,575 km", "High risk", "0.46 t",
      "Aid delivered by airfield", "Heraklion", "Sitia", "Plan quality", "within 8.4% of theoretical best"]) expect(results, t).toContain(t);
    expect(m.coverage_pct).toBeCloseTo(94.1);
    const tiles = [...document.querySelectorAll(".hero-tile")].map((t) => t.textContent);
    expect(tiles).toHaveLength(4);
    expect(tiles[0]).toContain("94%"); expect(tiles[0]).toContain("Aid delivered");
    expect(tiles[1]).toContain("88 / 88 t"); expect(tiles[1]).toContain("Medical aid");
    expect(tiles[2]).toContain("264 t"); expect(tiles[2]).toContain("Delivered on Day 1");
    expect(tiles[3]).toContain("8.4%"); expect(tiles[3]).toContain("Plan quality");
  });

  it("keeps the comparison, route finder, cost and weather panels", async () => {
    await renderApp();
    const lab = document.getElementById("lab").textContent;
    for (const t of ["+54 t", "Priority score", "3,291", "3,148", "Manual rule", "Difference"]) expect(lab, t).toContain(t);
    within(document.getElementById("routes")).getByText("Find fastest route");
    const impact = document.getElementById("impact").textContent;
    for (const t of ["Quick questions", "Scenario A", "Scenario B", "Compare A and B", "Dr. Inès Varga"]) expect(impact, t).toContain(t);
    const wx = document.getElementById("weather-tradeoff").textContent;
    for (const t of ["Aid delivered in 48 hours", "Distance flown in rough weather", "Current weather at relief airfields", "Kithira", "High risk (0.73)"]) expect(wx, t).toContain(t);
  });

  it("impact: a quick question plans both scenarios, compares them and Inès explains", async () => {
    await renderApp();
    await go("impact");
    const box = within(document.getElementById("impact"));
    const worse = structuredClone(plan);
    worse.plan.id = "worse";
    worse.plan.metrics.delivered_t -= 40;
    worse.plan.metrics.by_need = worse.plan.metrics.by_need.map((n) => (n.airfield === "LGKL" ? { ...n, delivered: Math.max(0, n.delivered - 40) } : n));
    api.plan.mockClear();
    api.plan.mockResolvedValueOnce(plan).mockResolvedValueOnce(worse);
    fireEvent.click(box.getByText("What if the Kalamata runway is hit?"));
    await box.findByText(/Scenario B delivers 40 t less aid than A/);
    expect(api.plan).toHaveBeenNthCalledWith(1, [], 0, "off", "", "");
    expect(api.plan).toHaveBeenNthCalledWith(2, ["runway_kalamata"], 6, "off", "", "");
    for (const t of ["Aid delivered in 48 h", "Who feels the difference", "Kalamata", "−40 t"]) box.getAllByText(t, { exact: false });
    fireEvent.click(box.getByText("Where does the difference hurt most?"));
    await box.findByText("Scenario B leaves Kalamata 40 t short.");
    expect(api.comparerBrief.mock.calls[0][1]).toEqual({ plan_id: "worse", label: expect.stringMatching(/^B: Runway hit/) });
  });

  it("schedule: 48 h Gantt, plan toggle shared with the hero, hover details", async () => {
    await renderApp();
    const sched = document.getElementById("schedule");
    const bars = sched.querySelectorAll(".tl-bar");
    expect(bars.length).toBe(plan.plan.sorties.length);
    fireEvent.mouseEnter(bars[0]);
    expect(sched.querySelector(".tl-detail").textContent).toMatch(/^Flight /);
    await waitFor(() => expect(within(sched).getByLabelText("Manual rule").disabled).toBe(false));
    fireEvent.click(screen.getAllByLabelText("Manual rule")[0]); // hero toggle
    expect(within(sched).getByLabelText("Manual rule").checked).toBe(true);
    expect(sched.querySelectorAll(".tl-bar").length).toBe(versus.rule.sorties.length);
  });

  it("advisors: 3 personas, quick questions incl. French, raw numbers, backstory", async () => {
    await renderApp();
    const adv = within(document.getElementById("advisors"));
    for (const a of analysts) adv.getByText(a.name);
    adv.getByText("Who is Morel?");
    adv.getByText("Pourquoi le CASA-01 fait-il autant de rotations ?");
    fireEvent.click(adv.getByLabelText("Show raw numbers behind this answer"));
    await waitFor(() => expect(document.querySelector("#advisors .facts").textContent).toContain("scenario"));
    fireEvent.click(adv.getByText("Pourquoi le CASA-01 fait-il autant de rotations ?"));
    await adv.findByText("Le CASA-01 vole vers les pistes courtes.");
  });

  it("IRIS header button: opens, shows the intro, closes with Esc, keeps the conversation", async () => {
    await renderApp();
    const launcher = screen.getByRole("button", { name: "Ask IRIS" });
    fireEvent.click(launcher);
    const dialog = screen.getByRole("dialog", { name: "IRIS" });
    expect(dialog.className).toContain("open");
    expect(dialog.textContent).toContain("Hi, I'm IRIS. I explain the current relief plan in plain words.");
    for (const a of analysts) within(dialog).getByText(a.name);
    within(dialog).getByLabelText("Show raw numbers behind this answer");
    const input = within(dialog).getByLabelText("Your question");
    fireEvent.change(input, { target: { value: "Quel avion manque ?" } });
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(dialog.className).not.toContain("open");
    fireEvent.click(launcher);
    expect(within(dialog).getByLabelText("Your question").value).toBe("Quel avion manque ?");
    expect(within(document.getElementById("advisors")).getByLabelText("Your question").value).toBe("Quel avion manque ?");
  });

  it("How to use: 4 plain steps and a glossary, closes with Esc", async () => {
    await renderApp();
    fireEvent.click(screen.getByRole("button", { name: /How to use/ }));
    const dialog = screen.getByRole("dialog", { name: "How to use AirBridge" });
    expect(dialog.querySelectorAll(".howto-steps li")).toHaveLength(4);
    for (const t of ["Pick a safety level", "Choose what goes wrong", "Ask IRIS to explain", "Priority score", "Crew duty hours"]) expect(dialog.textContent).toContain(t);
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(screen.queryByRole("dialog", { name: "How to use AirBridge" })).toBeNull();
  });

  it("explains the jargon with (i) tips", async () => {
    await renderApp();
    for (const [view, name] of [["mission", "What is plan quality?"], ["mission", "What is a round-trip flight (sortie)?"],
      ["schedule", "What is crew duty hours?"], ["lab", "What is priority score?"]]) {
      await go(view);
      expect(screen.getAllByRole("button", { name }).length, name).toBeGreaterThan(0);
    }
  });

  it("top bar: one link per view, and each opens its view full screen", async () => {
    await renderApp();
    expect(document.getElementById("view-overview").hidden).toBe(false);
    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    for (const [label, id] of [["Overview", "overview"], ["Mission", "mission"], ["Schedule", "schedule"], ["Impact", "impact"],
      ["Lab", "lab"], ["Validation", "validation"], ["Advisors", "advisors"], ["Graph", "graph"]]) {
      const secondary = ["lab","validation","advisors","graph"].includes(id);
      if (secondary && !nav.queryByText(label)) fireEvent.click(nav.getByText("Analysis"));
      expect(nav.getByText(label).getAttribute("href")).toBe(`#${id}`);
      await go(id);
      if (secondary) fireEvent.click(nav.getByText("Analysis"));
      expect(nav.getByText(label).getAttribute("aria-current")).toBe("page");
      expect([...document.querySelectorAll(".view")].filter((v) => !v.hidden).map((v) => v.id)).toEqual([`view-${id}`]);
    }
  });

  it("Start planning opens the mission view, with the map on stage and the panels on it", async () => {
    await renderApp();
    fireEvent.click(screen.getByText("Start planning"));
    await waitFor(() => expect(document.getElementById("view-mission").hidden).toBe(false));
    const stage = document.querySelector(".mission-stage");
    for (const id of ["map", "planner", "results"]) expect(stage.querySelector(`#${id}`), id).not.toBeNull();
    const first = plan.plan.sorties[0];
    const slider = within(stage).getByLabelText("Flight time");
    fireEvent.change(slider, {target: {value: String((first.takeoff_h + first.arrive_h)/2)}});
    expect(stage.querySelectorAll(".scheduled-plane").length).toBeGreaterThan(0);
    expect(stage.querySelectorAll(".field .pulse").length).toBeGreaterThan(0);
  });
  it("the hero toggle switches the tiles to the manual rule, compared with the smart plan", async () => {
    await renderApp();
    await waitFor(() => expect(screen.getAllByLabelText("Manual rule")[0].disabled).toBe(false));
    fireEvent.click(screen.getAllByLabelText("Manual rule")[0]);
    const tiles = [...document.querySelectorAll(".hero-tile")].map((t) => t.textContent);
    expect(tiles[0]).toContain("vs smart plan");
    expect(tiles[3]).toContain("Priority score");
    expect(tiles[3]).toContain("3,148");
    expect(document.querySelector(".schedule-diff").textContent).toContain("Smart plan vs. manual rule");
  });

  it("the start-time slider is off on a normal day and explains why", async () => {
    await renderApp();
    await go("mission");
    const planner = within(document.getElementById("planner"));
    expect(planner.getByRole("slider").disabled).toBe(true);
    expect(document.getElementById("planner").textContent).toContain("Only used when a problem is selected");
    fireEvent.change(planner.getByLabelText("Quick scenarios"), { target: { value: "1" } });
    expect(planner.getByRole("slider").disabled).toBe(false);
  });

  it("explains the routes, the rough-weather figures and the method", async () => {
    await renderApp();
    const results = document.getElementById("results").textContent;
    for (const t of ["Why these routes?", "Fuel bases:", "Sigonella", "Malta", "Normal day: Speed first"]) expect(results, t).toContain(t);
    expect(document.querySelectorAll(".route-back").length).toBeGreaterThan(0); // returns via Chania are drawn
    const methods = document.getElementById("methods").textContent;
    for (const t of ["Weather score", "Dijkstra", "payload-range", "CP-SAT", "Priority score", "Manual rule"]) expect(methods, t).toContain(t);
  });
  it("validation: the weather score against a year of METARs, and the model checks", async () => {
    await renderApp();
    const box = document.getElementById("validation");
    await waitFor(() => expect(box.textContent).toContain("Closed days with a real bad hour"));
    for (const t of ["23%", "Kalamata", "Bad hours caught", "Not tested", "Sitia", "45 of 45", "Sensitivity", "Cruise speed −10 %", "Iowa Environmental Mesonet"])
      expect(box.textContent, t).toContain(t);
  });
  it("validation: the checks of the check (decoder, hand-check days, lead time)", async () => {
    await renderApp();
    const box = document.getElementById("validation");
    await waitFor(() => expect(box.textContent).toContain("Checking the check"));
    for (const t of ["148,668", "Same bad / fine verdict", "2 days ahead (48–71 h)", "2026-04-02"]) expect(box.textContent, t).toContain(t);
    const card = within(document.getElementById("validation-selfcheck"));
    expect(card.getByText(/Sigonella, 2026-01-20/)).toBeTruthy();
    fireEvent.click(card.getByLabelText("Closed, false alarm"));
    expect(card.getByText(/Kalamata, 2025-12-25/)).toBeTruthy();
    expect(box.querySelectorAll(".val-hours .metar").length).toBeGreaterThan(20);
  });
});
