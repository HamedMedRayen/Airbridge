import { useId } from "react";

export const GLOSSARY = {
  priority: "Priority score: one number for how good a plan is. Urgent cargo (medicine first) and the hardest-hit airfields count more, and aid that arrives on Day 1 counts more than on Day 2.",
  quality: "Plan quality (optimality gap): the planner stops after a few seconds. This says how close its plan is, at most, to the best plan mathematically possible. 0% means it is the best.",
  sortie: "Sortie / round-trip flight: one aircraft loads cargo at its base, flies to a damaged airfield, unloads, and flies back.",
  rough: "Flown in rough weather: total kilometres of route legs whose weather score is 0.40 or more (out and back, all flights). It only counts the air route; weather at the airfields is in “Worst weather”. 0 km means no leg that bad is flown.",
  worst: "Worst weather: the highest weather score (0 calm to 1 severe) met by any flight, on a route leg or at an airfield it lands at (destination or refuelling stop). It only moves when a safety level or problem changes which legs and airfields are used.",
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
