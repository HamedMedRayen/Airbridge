// The hero's effect ladder (after the charles-hero-effects skill, MIT): the hero opens as a finished page, then gains
// its effects one at a time, each on top of the last, biggest change last, and stays on the final state.
// An effect is { name, dur, ease, apply(p) }: apply(0) is the page before it, apply(1) after it. apply must set state
// from p alone (it is called with 0 on mount and with 1 on jumps).
//
// ?hero=n in the URL holds state n (for checking renders); with reduced motion the hero opens on its final state.

export const lerp = (a, b, p) => a + (b - a) * p;
export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const part = (p, a, b) => clamp01((p - a) / (b - a)); // runs 0..1 while p runs a..b

function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (t) => ((ax * t + bx) * t + cx) * t, Y = (t) => ((ay * t + by) * t + cy) * t;
  return (x) => {
    let t = x;
    for (let i = 0; i < 8; i++) {
      const d = (3 * ax * t + 2 * bx) * t + cx;
      if (Math.abs(d) < 1e-6) break;
      t -= (X(t) - x) / d;
    }
    return Y(clamp01(t));
  };
}

export const ease = {
  linear: (u) => u,
  inOut: (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2),
  soft: bezier(0.45, 0, 0.2, 1),  // light and colour: rises, never snaps on
  swift: bezier(0.2, 0.8, 0.2, 1),
};

// Uncovers el with a straight soft edge moving across it. angle: 0 = left to right, 90 = top to bottom.
export function wipe(el, angle, p, soft = 14) {
  if (p <= 0) { el.style.opacity = "0"; return; }
  el.style.opacity = "";
  if (p >= 1) { el.style.maskImage = el.style.webkitMaskImage = ""; return; }
  const a = lerp(-soft, 100, p);
  el.style.maskImage = el.style.webkitMaskImage = `linear-gradient(${angle + 90}deg, #000 ${a}%, transparent ${a + soft}%)`;
}

function animate(dur, fn, e, alive) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const step = () => {
      if (!alive()) return resolve();
      const u = Math.min(1, (performance.now() - t0) / (dur * 1000));
      fn(e(u));
      if (u < 1) requestAnimationFrame(step); else resolve();
    };
    requestAnimationFrame(step);
  });
}

export function createLadder(effects, { reduced = false } = {}) {
  let alive = true;
  for (const fx of effects) fx.apply(0);
  const set = (n) => effects.forEach((fx, i) => fx.apply(i < n ? 1 : 0));
  const held = new URLSearchParams(location.search).get("hero");
  if (held !== null) set(+held);

  return {
    set,
    // the visitor's view: the finished page for `delay` s, then every step once, `gap` s apart, ending on the last state
    async play({ delay = 0.8, gap = 0.9 } = {}) {
      if (held !== null) return;
      if (reduced) { set(effects.length); return; }
      const wait = (s) => animate(s, () => {}, ease.linear, () => alive);
      await wait(delay);
      for (const [i, fx] of effects.entries()) {
        if (!alive) return;
        await animate(fx.dur, (p) => fx.apply(p), fx.ease || ease.soft, () => alive);
        if (i < effects.length - 1) await wait(gap);
      }
    },
    stop() { alive = false; },
  };
}
