import type { ComponentProps } from "react";
import { bubble } from "./brand-art";

// Keep the payload, image ref, tap target and four-module quiet zone intact.
// The mark fits inside the central 14% of each side. All encoders use H.
export function PassQr({size,...image}:ComponentProps<"img"> & {size:number}) {
  return <span data-testid="pass-qr" style={{display:"block",position:"relative",width:size,maxWidth:"100%",marginInline:"auto"}}>
    <img {...image} width={size} height={size} style={{display:"block",width:"100%",height:"auto"}} />
    <span aria-hidden="true" style={{position:"absolute",inset:"43%",pointerEvents:"none",
      background:"white url("+bubble.src+") center / auto 88% no-repeat"}} />
  </span>;
}
