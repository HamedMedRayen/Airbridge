import { useState } from "react";

const SUGGESTIONS = [
  "What changed compared with the undisrupted plan, and why?",
  "Which aircraft is the bottleneck?",
  "What will Kalamata hospital not receive in time?",
  "Pourquoi le CASA-01 fait-il autant de rotations ?",
];

export const IRIS_INTRO = "Hi, I'm IRIS. I explain the current relief plan in plain words. Every number I give comes straight from the planner; I never make decisions for you.";

const initials = (name) => name.replace(/^(Col\.|Maj\.)\s/, "").split(" ").map((p) => p[0]).join("");
// Portraits (AI-generated, fictional) shown in the existing round avatar slot, same size; initials if one fails to load.
const PHOTOS = { morel: "helene-morel", chen: "lucas-chen", diallo: "awa-diallo" };

function Avatar({ persona }) {
  const [failed, setFailed] = useState(false);
  const photo = !failed && PHOTOS[persona.id];
  return (
    <span className={`avatar ${photo ? "ab-avatar-photo" : ""}`} aria-hidden="true">
      {photo ? (
        <picture>
          <source type="image/avif" srcSet={`/airbridge/advisors/${photo}-avatar.avif`} />
          <img src={`/airbridge/advisors/${photo}-avatar.webp`} alt="" width="80" height="80" loading="lazy" decoding="async"
            onError={() => setFailed(true)} />
        </picture>
      ) : initials(persona.name)}
    </span>
  );
}

// The three advisors. State lives in useAdvisor (App), so the page section and the IRIS bubble show one conversation.
// variant "page": the original two-column layout. variant "iris": compact layout for the chat panel.
export default function Analysts({ analysts, advisor, variant = "page" }) {
  const { who, setWho, question, setQuestion, answer, asked, busy, error, facts, showFacts, setShowFacts, ask } = advisor;
  const persona = analysts.find((a) => a.id === who);
  if (!persona) return null;
  const last = persona.name.split(" ").slice(-1)[0];
  const iris = variant === "iris";

  return (
    <div className={`analysts ${iris ? "analysts-iris" : ""}`}>
      <div className="persona-list" role="tablist" aria-label="Choose an advisor">
        {analysts.map((a) => (
          <button key={a.id} type="button" role="tab" aria-selected={a.id === who} className={`persona ${a.id === who ? "on" : ""}`}
            onClick={() => setWho(a.id)} title={iris ? `${a.name}: ${a.role}` : undefined}>
            <Avatar persona={a} />
            <span><strong>{a.name}</strong><small>{a.role}{iris ? "" : `. ${a.voice}`}</small></span>
          </button>
        ))}
        <details className="backstory">
          <summary>Who is {last}?</summary>
          <p>{persona.backstory}</p>
        </details>
      </div>

      <div className="conversation">
        {!iris && (
          <form className="ask" onSubmit={(e) => { e.preventDefault(); ask(question); }}>
            <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={`Ask ${last} about this plan (English or French)`} aria-label="Your question" />
            <button type="submit" className="primary" disabled={busy}>{busy ? "Thinking…" : question.trim() ? "Ask" : "Brief me"}</button>
          </form>
        )}
        <div className="suggestions">
          {SUGGESTIONS.map((s) => <button type="button" key={s} onClick={() => { setQuestion(s); ask(s); }} disabled={busy}>{s}</button>)}
        </div>
        <div className="answer" aria-live="polite">
          {asked && <p className="asked">{asked}</p>}
          {answer ? answer.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>) :
            !busy && !error && (iris
              ? <p className="iris-intro">{IRIS_INTRO}</p>
              : <p className="muted">Pick an advisor or click a quick question above. They explain the current plan in plain words using only exact numbers from the solver.</p>)}
          {busy && !answer && <p className="muted">{persona.name} is reading the plan…</p>}
          {error && <p className="error">{error}</p>}
        </div>
        <label className="facts-toggle"><input type="checkbox" checked={showFacts} onChange={(e) => setShowFacts(e.target.checked)} /> Show raw numbers behind this answer</label>
        {showFacts && <pre className="facts">{facts ? JSON.stringify(facts, null, 2) : "Loading…"}</pre>}
        {iris && (
          <form className="ask" onSubmit={(e) => { e.preventDefault(); ask(question); }}>
            <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={`Ask ${last} (English or French)`} aria-label="Your question" />
            <button type="submit" className="primary" disabled={busy}>{busy ? "Thinking…" : question.trim() ? "Ask" : "Brief me"}</button>
          </form>
        )}
      </div>
    </div>
  );
}
