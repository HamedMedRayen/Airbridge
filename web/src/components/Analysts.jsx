import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";

const SUGGESTIONS = [
  "What changed compared with the undisrupted plan, and why?",
  "Which aircraft is the bottleneck?",
  "What will Kalamata hospital not receive in time?",
  "Pourquoi le CASA-01 fait-il autant de rotations ?",
];

export default function Analysts({ planId, analysts }) {
  const [who, setWho] = useState("morel");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [asked, setAsked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [facts, setFacts] = useState(null);
  const [showFacts, setShowFacts] = useState(false);
  const persona = analysts.find((a) => a.id === who);
  const stale = useRef(planId);

  useEffect(() => { setAnswer(""); setAsked(""); setFacts(null); stale.current = planId; }, [planId]);
  useEffect(() => { if (showFacts && !facts) api.facts(planId).then(setFacts).catch(() => {}); }, [showFacts, facts, planId]);

  async function ask(q) {
    setBusy(true); setError(""); setAnswer(""); setAsked(q || "Brief me on this plan.");
    try { await api.brief(who, planId, q, (t) => setAnswer((a) => a + t)); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  if (!persona) return null;
  return (
    <div className="analysts">
      <div className="persona-list" role="tablist" aria-label="Choose an analyst">
        {analysts.map((a) => (
          <button key={a.id} role="tab" aria-selected={a.id === who} className={`persona ${a.id === who ? "on" : ""}`}
            onClick={() => { setWho(a.id); setAnswer(""); setAsked(""); }}>
            <span className="avatar" aria-hidden="true">{a.name.replace(/^(Col\.|Maj\.)\s/, "").split(" ").map((p) => p[0]).join("")}</span>
            <span><strong>{a.name}</strong><small>{a.role}. {a.voice}</small></span>
          </button>
        ))}
        <details className="backstory">
          <summary>Who is {persona.name.split(" ").slice(-1)[0]}?</summary>
          <p>{persona.backstory}</p>
        </details>
      </div>

      <div className="conversation">
        <form className="ask" onSubmit={(e) => { e.preventDefault(); ask(question); }}>
          <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={`Ask ${persona.name.split(" ").slice(-1)[0]} about this plan (English or French)`} aria-label="Your question" />
          <button type="submit" className="primary" disabled={busy}>{busy ? "Thinking…" : question.trim() ? "Ask" : "Brief me"}</button>
        </form>
        <div className="suggestions">
          {SUGGESTIONS.map((s) => <button type="button" key={s} onClick={() => { setQuestion(s); ask(s); }} disabled={busy}>{s}</button>)}
        </div>
        <div className="answer" aria-live="polite">
          {asked && <p className="asked">{asked}</p>}
          {answer ? answer.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>) :
            !busy && !error && <p className="muted">Pick an advisor or click a quick question above. They explain the current plan in plain words using only exact numbers from the solver.</p>}
          {busy && !answer && <p className="muted">{persona.name} is reading the plan…</p>}
          {error && <p className="error">{error}</p>}
        </div>
        <label className="facts-toggle"><input type="checkbox" checked={showFacts} onChange={(e) => setShowFacts(e.target.checked)} /> Show raw numbers behind this answer</label>
        {showFacts && <pre className="facts">{facts ? JSON.stringify(facts, null, 2) : "Loading…"}</pre>}
      </div>
    </div>
  );
}
