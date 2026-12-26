export function ArchBackdropSvg({ dark }: { dark: boolean }) {
  const roof = dark ? "#6a5036" : "#8b735d";
  const wall = dark ? "#30261d" : "#c7b8a1";
  const glow = dark ? "#f0b968" : "#fffaf0";
  const orb = dark ? "rgba(240, 185, 104, 0.25)" : "rgba(255, 255, 255, 0.48)";

  return (
    <svg
      className="cm-banner-svg"
      viewBox="0 0 340 152"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <circle cx="272" cy="36" r="22" fill={orb} />
      <path
        d="M0 124 Q90 90 180 116 T340 98 L340 152 L0 152 Z"
        fill="var(--cm-banner-hill)"
        opacity="0.65"
      />
      <path d="M126 72 Q218 48 310 72 L294 80 L142 80 Z" fill={roof} />
      <path d="M150 56 Q218 38 286 56 L274 63 L162 63 Z" fill={roof} />
      <rect x="160" y="80" width="116" height="60" fill={wall} />
      <rect x="176" y="94" width="16" height="22" rx="2" fill={glow} opacity="0.86" />
      <rect x="210" y="94" width="16" height="22" rx="2" fill={glow} opacity="0.86" />
      <rect x="244" y="94" width="16" height="22" rx="2" fill={glow} opacity="0.86" />
      <rect x="148" y="138" width="140" height="14" fill={roof} opacity="0.55" />
    </svg>
  );
}

export function MiniRingSvg({ rate }: { rate: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const clamped = Number.isFinite(rate) ? Math.max(0, Math.min(100, rate)) : 0;
  const dash = (clamped / 100) * c;

  return (
    <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
      <circle
        cx="20"
        cy="20"
        r={r}
        fill="none"
        stroke="var(--cm-subtle)"
        strokeWidth="4.5"
      />
      <circle
        cx="20"
        cy="20"
        r={r}
        fill="none"
        stroke="var(--cm-accent)"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeDasharray={`${dash.toFixed(1)} ${c.toFixed(1)}`}
        transform="rotate(-90 20 20)"
      />
    </svg>
  );
}
