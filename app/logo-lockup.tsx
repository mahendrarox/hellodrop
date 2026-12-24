import { artwork, outlinePath, sheetClip } from "./brand-art";

type Props = { size?: number; className?: string; compact?: boolean };

/** Preserve the header footprint. All lettering, the O and the tail are in the supplied artwork. */
export function LogoLockup({ size, className, compact = false }: Props) {
  return (
    <svg data-testid={compact ? "logo-icon" : "logo-lockup"}
      className={className ?? (compact ? undefined : "hd-lockup")}
      width={size ?? "100%"} height={size} viewBox="0 0 105 100" preserveAspectRatio="xMidYMid meet"
      aria-hidden="true" focusable="false" style={{ display: "block", flex: "none" }}>
      <g transform="translate(-8 -2) scale(.125)">
        <image href={artwork.src} width={artwork.width} height={artwork.height}
          style={{ clipPath: 'path("' + outlinePath + '")' }} />
      </g>
    </svg>
  );
}

export function SheetLogo() {
  return <img className="p1b-brand" data-testid="logo-lockup" src={artwork.src}
    alt="HelloDrop" width={artwork.width} height={artwork.height} draggable={false}
    style={{ clipPath: sheetClip }} />;
}
