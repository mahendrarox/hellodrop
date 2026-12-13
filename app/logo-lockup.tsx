import { LOGO_RED } from "./logo-icon";

/**
 * Full brand lockup (Issue #218: hello at 80% of DROP height, DROP dominant): red speech bubble holding "hello" over "DROP", droplet cut
 * into the O, tail bottom-right, slight tilt. Pure vector, transparent background.
 */
export function LogoLockup() {
  const font = "'DM Sans', system-ui, sans-serif";
  return (
    <svg data-testid="logo-lockup" className="hd-lockup" viewBox="0 0 105 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false" style={{ display: "block", flex: "none", background: "none" }}>
      <g transform="rotate(-4 52.5 42)">
        <rect data-testid="logo-bubble" x="6" y="6" width="93" height="72" rx="16" fill={LOGO_RED} />
        <path data-testid="logo-tail" d="M62 74 L84 94 L80 74 Z" fill={LOGO_RED} />
        <text data-testid="logo-hello" x="52.5" y="36" textAnchor="middle" fontFamily={font} fontSize="20" fontWeight="700" fill="#fff">hello</text>
        <text data-testid="logo-d" x="12" y="68" fontFamily={font} fontSize="25" fontWeight="800" fill="#fff">D</text>
        <text data-testid="logo-r" x="30.5" y="68" fontFamily={font} fontSize="25" fontWeight="800" fill="#fff">R</text>
        <path data-testid="logo-o" d="M47.5 57 A10 10 0 1 0 67.5 57 A10 10 0 1 0 47.5 57 Z" fill="#fff" />
        <path data-testid="logo-droplet" d="M57.5 50 C57.5 50 52.8 55.8 52.8 59 A4.7 4.7 0 0 0 62.2 59 C62.2 55.8 57.5 50 57.5 50 Z" fill={LOGO_RED} />
        <text data-testid="logo-p" x="70" y="68" fontFamily={font} fontSize="25" fontWeight="800" fill="#fff">P</text>
      </g>
    </svg>
  );
}
