# Hatua logo sources

The logo (a white "h" with a curled top on navy) is drawn as SVG so every size stays sharp.
The PNGs in `../public` are made from these files.

| File | Makes |
| --- | --- |
| `../public/icon.svg` | browser tab icon, notifications; also `icon-192.png` and `icon-512.png` (rounded corners) |
| `icon-square.svg` | `apple-touch-icon.png` (180 x 180; the phone rounds the corners) |
| `icon-maskable.svg` | `icon-maskable-512.png` (the mark sits inside Android's safe circle) |
| `og-image.svg` | `og-image.png` (1200 x 630 link preview) |

To make the PNGs again, open the SVG in a browser at the size in the table and save it as PNG,
or use any SVG tool (for example `rsvg-convert -w 512 -h 512 icon.svg > icon-512.png`).
