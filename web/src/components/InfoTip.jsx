import { useId } from "react";

export const GLOSSARY = {
  priority: "Priority score: one number for how good a plan is. Urgent cargo (medicine first) and the hardest-hit airfields count more, and aid that arrives on Day 1 counts more than on Day 2.",
  quality: "Plan quality (optimality gap): the planner stops after a few seconds. This says how close its plan is, at most, to the best plan mathematically possible. 0% means it is the best.",
  sortie: "Sortie / round-trip flight: one aircraft loads cargo at its base, flies to a damaged airfield, unloads, and flies back.",
  duty: "Crew duty hours: the hours per day a crew is allowed to work. Every flight must start and finish inside this window.",
};

// Small (i) button that shows a plain-language explanation on hover or keyboard focus.
export default function InfoTip({ term, label }) {
  const id = useId();
  return (
    <span className="infotip">
      <button type="button" className="infotip-btn" aria-describedby={id} aria-label={`What is ${label || term}?`} />
      <span role="tooltip" id={id} className="infotip-text">{GLOSSARY[term]}</span>
    </span>
  );
}
