// Simple inline SVG icons (stroke = currentColor). No external images.
const base = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8,
  strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, focusable: "false" };

export const PlaneIcon = (p) => (
  <svg {...base} {...p}><path d="M10.5 3.5 12 3l1.5.5v6.2l7.5 4.3v2l-7.5-2.2v4.4l2.5 1.8v1.5L12 20.6 8 21.5V20l2.5-1.8v-4.4L3 16v-2l7.5-4.3z" /></svg>
);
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
