import useScramble from "../hooks/useScramble.js";

// A number that rolls like a departure board when it changes. Screen readers (and copy-paste) get the final value only.
export default function Roll({ value, delay = 0 }) {
  const shown = useScramble(value, delay);
  return <><span className="sr-only">{value}</span><span aria-hidden="true" className="roll">{shown}</span></>;
}
