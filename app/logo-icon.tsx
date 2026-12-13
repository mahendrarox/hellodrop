export const LOGO_RED = "#F93A25";
/** Speech-bubble body: rounded rectangle, tilted slightly (see BUBBLE_TRANSFORM). 64x64 box. */
export const BUBBLE = { x: 6, y: 6, width: 52, height: 42, rx: 12 };
/** Tail pointing down at the bottom right; same red as the body. */
export const TAIL_PATH = "M36 44 L56 60 L52 44 Z";
export const BUBBLE_TRANSFORM = "rotate(-6 32 28)";
/** Droplet centred in the bubble: point up, round bottom. */
export const DROPLET_PATH = "M32 14 C32 14 22 25 22 31 A10 10 0 0 0 42 31 C42 25 32 14 32 14 Z";

/** Brand symbol: red speech bubble with a white droplet. Pure vector, no bitmap. */
export function LogoIcon({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg data-testid="logo-icon" className={className} width={size} height={size} viewBox="0 0 64 64" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false" style={{ display: "block", flex: "none" }}>
      <g transform={BUBBLE_TRANSFORM} fill={LOGO_RED}>
        <rect data-testid="logo-bubble" {...BUBBLE} fill={LOGO_RED} />
        <path data-testid="logo-tail" d={TAIL_PATH} fill={LOGO_RED} />
      </g>
      <path data-testid="logo-droplet" d={DROPLET_PATH} fill="#fff" />
    </svg>
  );
}
