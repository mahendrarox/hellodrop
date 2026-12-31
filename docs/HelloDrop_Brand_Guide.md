# HelloDrop brand guide

Mahendra (Kumar) chose the red, the white and both logos on December 30, 2026. This replaces the earlier red and icon. Claude wrote the usage rules and the app list.

## Colors

| Use | Color |
|---|---|
| HelloDrop red: logo, buttons, passes, icons | `#E50914` |
| White: text on red, logo letters, the drop | `#FFFFFF` |
| Near black: background | `#0B0B0B` |
| Dark card | `#171717` |
| Light background | `#FAF8F4` |
| Gold: price and highlights | `#FFDA75` |
| Green: success | `#15803D` |
| Small red words on black, such as LIVE | `#EE5F66` |

- Do not use the old red, `#E10600`.
- No color gradients.
- Text on red is always pure white. Claim and Pay are 21px, extra bold.
- The font does not change.

## Logo 1: hello DROP

File: `HelloDrop_Logo` (SVG and PNG). Red drop inside the white O. Do not redraw it or change its shape.

Use it for the top of the website, Studio, flyers, posters, counter signs, the end of videos, emails and restaurant pages.

## Logo 2: Bubble drop, no words

File: `HelloDrop_Bubble_Drop` (SVG and PNG). White drop inside the red bubble.
`HelloDrop_Square_Icon.png` is the same logo on a white square with safe space around it.

Use it where space is small or the name is already next to it: app icon, browser tab icon, social profile photo, corner of a video, middle of a QR code, bag stickers.

## Rules

- If someone could see it and not know the name, use hello DROP.
- Never put both logos side by side.
- Do not stretch, tilt, outline, recolor or add a shadow.
- Use SVG on the website and for printing. Use PNG for social media.

## What to update in the app

1. **Red and button text:** already built in pull request #521. Merge that first. Do not build it again.
2. **Website and Studio logo:** replace the picture used today (`public/feed-preview/hellodrop.png`) with `HelloDrop_Logo`. The background is see-through, so the outline that hides the old dark edge (`app/brand-art.ts`) needs to match or go away.
3. **Small icons:** use the bubble drop for the browser tab icon (`app/icon.svg`) and the phone icon (`app/apple-icon.png`). The phone icon needs a solid white background.
4. **Other places:** share cards, passes, QR codes, email and text previews, the Details screen (#517) and the For restaurants page.
5. **Checks:** update the logo tests and pinned file checks to the new files. Keep the checks; do not remove them.
6. **Look at it** on phone widths 320, 390 and 430, on black and on white.

Staging code only. No publishing, no production or www change, no database change. Claude reviews the exact version before it merges.

Note for #517: the approved Details screen uses the words "hello DROP" without the bubble. Keep that, in the new red.
