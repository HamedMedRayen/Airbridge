import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";

// Advisor conversation state, lifted out of <Analysts> so the page section and the IRIS bubble
// share one conversation that survives closing and reopening the bubble. Same calls and resets as before.
export default function useAdvisor(planId) {
  const [who, setWhoRaw] = useState("morel");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [asked, setAsked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [facts, setFacts] = useState(null);
  const [showFacts, setShowFacts] = useState(false);
  const stale = useRef(planId);

  useEffect(() => { setAnswer(""); setAsked(""); setFacts(null); stale.current = planId; }, [planId]);
  useEffect(() => { if (planId && showFacts && !facts) api.facts(planId).then(setFacts).catch(() => {}); }, [showFacts, facts, planId]);

  async function ask(q) {
    setBusy(true); setError(""); setAnswer(""); setAsked(q || "Brief me on this plan.");
    try { await api.brief(who, planId, q, (t) => setAnswer((a) => a + t)); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  const setWho = (id) => { setWhoRaw(id); setAnswer(""); setAsked(""); };

  return { who, setWho, question, setQuestion, answer, asked, busy, error, facts, showFacts, setShowFacts, ask };
}
