import { LOGO_RED } from "./logo-icon";

/**
 * Full brand lockup: red speech bubble holding "hello" over "DROP", droplet cut
 * into the O, tail bottom-right, slight tilt. Pure vector, transparent background.
 */
export function LogoLockup() {
  const font = "'DM Sans', system-ui, sans-serif";
  return (
    <svg data-testid="logo-lockup" className="hd-lockup" viewBox="0 0 105 100" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false" style={{ display: "block", flex: "none", background: "none" }}>
      <g transform="rotate(-4 52.5 42)">
        <rect data-testid="logo-bubble" x="6" y="6" width="93" height="72" rx="16" fill={LOGO_RED} />
        <path data-testid="logo-tail" d="M62 74 L84 94 L80 74 Z" fill={LOGO_RED} />
        <text data-testid="logo-hello" x="52.5" y="38" textAnchor="middle" fontFamily={font} fontSize="22" fontWeight="700" fill="#fff">hello</text>
        <text data-testid="logo-d" x="13" y="67" fontFamily={font} fontSize="24" fontWeight="800" fill="#fff">D</text>
        <text data-testid="logo-r" x="31" y="67" fontFamily={font} fontSize="24" fontWeight="800" fill="#fff">R</text>
        <path data-testid="logo-o" d="M48 56 A9.5 9.5 0 1 0 67 56 A9.5 9.5 0 1 0 48 56 Z" fill="#fff" />
        <path data-testid="logo-droplet" d="M57.5 49.5 C57.5 49.5 53 55 53 58 A4.5 4.5 0 0 0 62 58 C62 55 57.5 49.5 57.5 49.5 Z" fill={LOGO_RED} />
        <text data-testid="logo-p" x="70" y="67" fontFamily={font} fontSize="24" fontWeight="800" fill="#fff">P</text>
      </g>
    </svg>
  );
}
