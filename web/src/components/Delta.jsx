import { fmt } from "../api.js";

// Change versus a reference plan (the undisrupted plan unless `label` names another one). Shared by the results panel
// and the hero tiles so both show identical numbers.
export default function Delta({ now, base, unit = "t", digits = 0, invert = false, label = "normal day" }) {
  const d = now - base;
  if (Math.abs(d) < 0.05) return <span className="delta same">same as {label}</span>;
  const good = invert ? d < 0 : d > 0;
  return <span className={`delta ${good ? "up" : "down"}`}>{d > 0 ? "+" : "−"}{fmt(Math.abs(d), digits)} {unit} vs {label}</span>;
}
