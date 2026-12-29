import palette from "./brand.json";

export const brandRed=palette.red;
export const brandRGB=brandRed.slice(1).match(/../g)!.map(x=>parseInt(x,16));
// White tint for small text over the shaded video. Solid actions use white type.
export const brandOnDark="rgb("+brandRGB.map(x=>Math.round(x*.65+255*.35)).join(", ")+")";
export const brandStyle={"--brand":brandRed,"--brand-on-dark":brandOnDark};
