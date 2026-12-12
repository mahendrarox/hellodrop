import { LOGO_RED } from "./logo-icon";

/**
 * Full brand lockup: red speech bubble holding "hello" over "DROP", droplet cut
 * into the O, tail bottom-right, slight tilt. Pure vector, transparent background.
 */
export function LogoLockup() {
  const font = "'DM Sans', system-ui, sans-serif";
  return (
    <svg data-testid="logo-lockup" className="hd-lockup" viewBox="0 0 120 80" aria-hidden="true" focusable="false" style={{ display: "block", flex: "none", background: "none" }}>
      <g transform="rotate(-4 60 34)">
        <rect data-testid="logo-bubble" x="4" y="4" width="112" height="58" rx="15" fill={LOGO_RED} />
        <path data-testid="logo-tail" d="M80 58 L106 77 L101 58 Z" fill={LOGO_RED} />
        <text data-testid="logo-hello" x="60" y="29" textAnchor="middle" fontFamily={font} fontSize="17" fontWeight="700" fill="#fff" textLength="62" lengthAdjust="spacingAndGlyphs">hello</text>
        <text data-testid="logo-d" x="25" y="52" fontFamily={font} fontSize="22" fontWeight="800" fill="#fff" textLength="15" lengthAdjust="spacingAndGlyphs">D</text>
        <text data-testid="logo-r" x="41" y="52" fontFamily={font} fontSize="22" fontWeight="800" fill="#fff" textLength="15" lengthAdjust="spacingAndGlyphs">R</text>
        <path data-testid="logo-o" d="M58 44.3 A8 8 0 1 0 74 44.3 A8 8 0 1 0 58 44.3 Z" fill="#fff" />
        <path data-testid="logo-droplet" d="M66 38.5 C66 38.5 62 43 62 45.5 A4 4 0 0 0 70 45.5 C70 43 66 38.5 66 38.5 Z" fill={LOGO_RED} />
        <text data-testid="logo-p" x="76" y="52" fontFamily={font} fontSize="22" fontWeight="800" fill="#fff" textLength="15" lengthAdjust="spacingAndGlyphs">P</text>
      </g>
    </svg>
  );
}
