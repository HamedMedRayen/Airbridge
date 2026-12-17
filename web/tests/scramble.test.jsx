import { describe, it, expect, vi, afterEach } from "vitest";
import { render, act } from "@testing-library/react";
import useScramble from "../src/hooks/useScramble.js";

function Show({ value, delay = 0 }) {
  return <p data-testid="v">{useScramble(value, delay)}</p>;
}

describe("departure-board numbers (useScramble)", () => {
  afterEach(() => vi.useRealTimers());

  it("rolls only the digits, then settles on the exact new value", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance", "setTimeout"] });
    const { getByTestId, rerender } = render(<Show value="–" />);
    expect(getByTestId("v").textContent).toBe("–");

    rerender(<Show value="88 / 88 t" delay={80} />);
    act(() => { vi.advanceTimersByTime(300); });
    const mid = getByTestId("v").textContent;
    expect(mid).toHaveLength("88 / 88 t".length);
    expect(mid.replace(/\d/g, "0")).toBe("00 / 00 t"); // symbols never move

    act(() => { vi.advanceTimersByTime(1000); });
    expect(getByTestId("v").textContent).toBe("88 / 88 t");
  });

  it("shows the value at once when reduced motion is on", () => {
    const original = window.matchMedia;
    window.matchMedia = (q) => ({ ...original(q), matches: q.includes("reduce") });
    try {
      const { getByTestId, rerender } = render(<Show value="–" />);
      rerender(<Show value="94%" />);
      expect(getByTestId("v").textContent).toBe("94%");
    } finally { window.matchMedia = original; }
  });
});
