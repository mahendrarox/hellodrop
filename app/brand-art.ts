// WEB-05 · The founder's JPEG, with metadata stripped. No typeset substitute.
// This single outline hides only the dark surround, in source pixel coordinates.
export const artwork = {
  src: "/feed-preview/hellodrop.jpg",
  width: 1057,
  height: 803,
  outline: [
    [84,281], [91,233], [110,199], [143,166], [185,145], [222,139],
    [719,72], [761,73], [803,88], [835,116], [856,153], [867,193],
    [886,474], [883,514], [867,554], [835,588], [793,612], [736,624],
    [768,755], [603,642], [254,686], [211,683], [169,666], [137,634],
    [116,594], [110,554],
  ],
} as const;

export const outlinePath = "M" + artwork.outline.map(([x,y]) => x + " " + y).join("L") + "Z";
export const sheetClip = "polygon(" + artwork.outline.map(([x,y]) =>
  (100 * x / artwork.width) + "% " + (100 * y / artwork.height) + "%"
).join(",") + ")";
