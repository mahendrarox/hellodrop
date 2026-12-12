export const LOGO_RED = "#F93A25";
/** Droplet path in a 64x64 box: point up, round bottom. Shared by the favicon files. */
export const DROPLET_PATH = "M32 14 C32 14 21 28 21 36 A11 11 0 0 0 43 36 C43 28 32 14 32 14 Z";

/** Brand symbol: red circle with a white droplet. Pure vector, no bitmap. */
export function LogoIcon({ size = 32 }: { size?: number }) {
  return (
    <svg data-testid="logo-icon" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false" style={{ display: "block", flex: "none" }}>
      <circle cx="32" cy="32" r="32" fill={LOGO_RED} />
      <path d={DROPLET_PATH} fill="#fff" />
    </svg>
  );
}
