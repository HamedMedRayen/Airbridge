import { useEffect, useRef, useState } from "react";
import usePrefersReducedMotion from "./usePrefersReducedMotion.js";

const DIGITS = "0123456789";
const DURATION = 600; // ms for one value to settle, left to right

// Departure-board effect: when `value` changes, its digits roll through random digits and settle one by one.
// Symbols (%, t, /, spaces) never move, so the width stays put with tabular numbers.
// Placeholders (no digit at all, such as "–") are shown as they are.
export default function useScramble(value, delay = 0) {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState(value);
  const prev = useRef(value);

  useEffect(() => {
    const from = prev.current;
    prev.current = value;
    if (value === from || reduced || !/\d/.test(value) || typeof requestAnimationFrame !== "function") {
      setShown(value);
      return;
    }
    let raf = 0, start = null;
    const tick = () => {
      const now = performance.now();
      start ??= now + delay; // starts on the first frame, so a slow first frame never skips the roll
      const t = (now - start) / DURATION;
      if (t >= 1) { setShown(value); return; }
      const settled = Math.max(0, t) * value.length;
      setShown([...value].map((c, i) => (i < settled || !DIGITS.includes(c) ? c : DIGITS[(Math.random() * 10) | 0])).join(""));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, delay, reduced]);

  return shown;
}
