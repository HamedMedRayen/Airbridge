// Original top-down drawing of a four-turboprop high-wing airlifter, nose towards the viewer.
export default function Airlifter({ className }) {
  const engines = [-230, -128, 128, 230];
  return (
    <svg className={className} viewBox="0 0 800 640" role="img" aria-label="Four-engine transport aircraft seen from above">
      <defs>
        <linearGradient id="metal" x1="0" x2="1">
          <stop offset="0" stopColor="#5c7182" /><stop offset=".45" stopColor="#c9d4db" />
          <stop offset=".55" stopColor="#dfe6ea" /><stop offset="1" stopColor="#6b8091" />
        </linearGradient>
        <linearGradient id="wing" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#aab9c4" /><stop offset="1" stopColor="#6c8293" />
        </linearGradient>
        <radialGradient id="prop"><stop offset="0" stopColor="#dfe6ea" stopOpacity=".55" /><stop offset="1" stopColor="#dfe6ea" stopOpacity="0" /></radialGradient>
        <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="26" stdDeviation="18" floodColor="#07121a" floodOpacity=".45" /></filter>
      </defs>
      <g filter="url(#shadow)">
        {/* tailplane */}
        <path d="M400 92 L560 70 L566 92 L420 128 L380 128 L234 92 L240 70 Z" fill="url(#wing)" />
        {/* wing: slight sweep, long span */}
        <path d="M400 250 L770 288 L774 312 L420 330 L380 330 L26 312 L30 288 Z" fill="url(#wing)" />
        <path d="M400 252 L770 290" stroke="#e9eef1" strokeOpacity=".5" strokeWidth="2" />
        <path d="M400 252 L30 290" stroke="#e9eef1" strokeOpacity=".5" strokeWidth="2" />
        {engines.map((x) => (
          <g key={x} transform={`translate(${400 + x} ${x * x > 30000 ? 300 : 296})`}>
            <rect x="-15" y="-10" width="30" height="96" rx="14" fill="url(#metal)" />
            <ellipse cx="0" cy="90" rx="64" ry="9" fill="url(#prop)" />
            <path d="M0 86 l-3 10 h6 z" fill="#2a3b48" />
          </g>
        ))}
        {/* fuselage */}
        <path d="M400 40 C422 40 430 70 432 130 L438 470 C438 540 420 600 400 606 C380 600 362 540 362 470 L368 130 C370 70 378 40 400 40 Z" fill="url(#metal)" />
        {/* cockpit glazing */}
        <path d="M382 560 C388 580 412 580 418 560 L414 548 C406 556 394 556 386 548 Z" fill="#1d2c38" />
        <path d="M400 130 V520" stroke="#f3f6f8" strokeOpacity=".35" strokeWidth="2" />
        {/* roundel */}
        <circle cx="400" cy="210" r="14" fill="#1d3f66" /><circle cx="400" cy="210" r="9" fill="#eef3f6" /><circle cx="400" cy="210" r="4" fill="#b8423c" />
      </g>
    </svg>
  );
}
