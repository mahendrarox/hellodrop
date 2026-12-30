import { artwork, bubble } from "./brand-art";

type Props = { size?: number; className?: string; compact?: boolean };

/** Keep the existing header slot and center the unmodified asset inside it. */
export function LogoLockup({ size, className, compact = false }: Props) {
  const mark = compact ? bubble : artwork;
  return (
    <svg data-testid={compact ? "logo-icon" : "logo-lockup"}
      className={className ?? (compact ? undefined : "hd-lockup")}
      width={size ?? "100%"} height={size} viewBox="0 0 105 100" preserveAspectRatio="xMidYMid meet"
      aria-hidden="true" focusable="false" style={{ display: "block", flex: "none" }}>
      <image data-testid={compact ? "logo-droplet" : undefined} href={mark.src}
        width="105" height="100" preserveAspectRatio="xMidYMid meet" />
    </svg>
  );
}

export function SheetLogo() {
  return <img className="p1b-brand" data-testid="logo-lockup" src={artwork.src}
    alt="HelloDrop" width={artwork.width} height={artwork.height} draggable={false} />;
}
