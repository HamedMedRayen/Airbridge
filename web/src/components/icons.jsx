// Simple inline SVG icons (stroke = currentColor). No external images.
const base = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8,
  strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, focusable: "false" };

export const HelpIcon = (p) => (
  <svg {...base} {...p}><circle cx="12" cy="12" r="9" /><path d="M9.5 9.3a2.6 2.6 0 0 1 5 .9c0 1.8-2.5 2.3-2.5 3.8" /><path d="M12 17.2h.01" /></svg>
);
export const ArrowUpIcon = (p) => (
  <svg {...base} {...p}><path d="M12 19V5" /><path d="m6 11 6-6 6 6" /></svg>
);
export const CloseIcon = (p) => (
  <svg {...base} {...p}><path d="M6 6l12 12M18 6 6 18" /></svg>
);
// IRIS: a small iris/rainbow arc with a message tail, for the messenger goddess
export const IrisIcon = (p) => (
  <svg {...base} {...p}>
    <path d="M4 18.5V12a8 8 0 0 1 16 0v1.2a5.3 5.3 0 0 1-5.3 5.3H9l-5 3z" />
    <path d="M8 13a4 4 0 0 1 8 0" />
    <path d="M10.5 13a1.5 1.5 0 0 1 3 0" />
  </svg>
);
export const SunIcon = (p) => (
  <svg {...base} {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
);
export const MoonIcon = (p) => (
  <svg {...base} {...p}><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" /></svg>
);
